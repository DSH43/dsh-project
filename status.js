/**
 * dsh-project 的「项目状态」半边。
 *
 * 和上下文那一半分工：context.md 是稳定背景（人写），status.json 是动态状态
 * （/tidy 生成）。两者都注入系统提示词，状态额外提供读、写、生成三个路由，
 * 供客户端面板和 /tidy 使用。
 *
 * 这里不删会话、不换会话：删除由 dsh-session-delete 的 sessionPurge 负责，
 * 换会话由客户端负责。任何一个失败都停在原地。
 */

import { readFileSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'

const BASE_PATH = '/plugins/dsh-project'
const PLAN_ROUTE = BASE_PATH + '/status/plan'
const COMMIT_ROUTE = BASE_PATH + '/status/commit'
const READ_ROUTE = BASE_PATH + '/status/read'
const MAX_BODY_BYTES = 1024 * 1024
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const SECTION_NAME = 'project:status'
/** 排在人物设定（0）和工作区上下文（100）之后、计划策略（500）之前。 */
const SECTION_ORDER = 120

const DEFAULT_STATUS_DIR = '.dsh/status'
const DEFAULT_MAX_SOURCE_CHARS = 160000
const DEFAULT_MAX_TOKENS = 8192
const DEFAULT_TIMEOUT_MS = 120000

const INSTRUCTION = [
  '你是项目状态记录员。下面是一段工作对话，请把它压缩成一份项目状态 JSON。',
  '只输出 JSON，不要解释，不要代码块。',
  '',
  '字段要求：',
  '- summary：给用户看的接续摘要，100-200 字，一段连贯的话：上一轮在做什么、得出了什么结论、现在停在哪。',
  '- goal：项目目标，一句话；不明确就写当前在做的事。',
  '- state：当前进展，一句话。',
  '- doing：正在做的事，字符串数组，最多 5 条。',
  '- todo：待办，字符串数组，最多 8 条。',
  '- decisions：当前仍然有效的决策，数组，每项 {"text":"…","why":"…"}；被否掉的方案不要写。',
  '- rules：必须遵守的规则，字符串数组，最多 8 条。',
  '- next：下一步做什么，一句话。',
  '',
  '纪律：',
  '- 只记录改变判断的事实和仍然有效的结论。',
  '- 讨论过程、被否定的方案、一次性的琐事都不要写。',
  '- 已知的旧状态如果仍然有效就保留，过时就删掉。',
].join('\n')

/** 去掉摘要后的状态副本：摘要每次重写，不作为下一版的输入。 */
function withoutSummary(status) {
  const { summary, ...rest } = status
  void summary
  return rest
}

function positiveInt(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

/** 状态相关的配置；路径必须是相对的，避免写到工作区外。 */
export function resolveStatusConfig(config) {
  const source = config !== null && typeof config === 'object' ? config : {}
  const raw = typeof source.statusDir === 'string' && source.statusDir.trim() !== ''
    ? source.statusDir.trim()
    : DEFAULT_STATUS_DIR
  if (isAbsolute(raw)) throw new Error('statusDir 必须是相对路径')
  const clean = normalize(raw)
  if (clean === '..' || clean.startsWith('..' + sep)) throw new Error('statusDir 不能跳出会话目录')
  return {
    statusDir: clean,
    maxSourceChars: positiveInt(source.maxSourceChars, DEFAULT_MAX_SOURCE_CHARS),
    maxTokens: positiveInt(source.maxTokens, DEFAULT_MAX_TOKENS),
    timeoutMs: positiveInt(source.timeoutMs, DEFAULT_TIMEOUT_MS),
  }
}

/** 会话 cwd 对应的工作区 id；客户端据此在新会话里重建继承。 */
function workspaceIdFor(ctx, cwd) {
  try {
    const registry = ctx.get('workspaceRegistry')
    if (registry === undefined || typeof registry.list !== 'function') return undefined
    for (const workspace of registry.list()) {
      if (workspace.path === cwd) return workspace.id
    }
  } catch {
    // 没有注册表或读失败：交给客户端自己找
  }
  return undefined
}

/** 会话当前目录：优先 workingDirectory 的生效值，退回 header。 */
export function cwdOf(ctx, session) {
  try {
    const workingDirectory = ctx.get('workingDirectory')
    if (workingDirectory !== undefined && typeof workingDirectory.get === 'function') {
      const current = workingDirectory.get(session)
      if (typeof current === 'string' && current !== '') return current
    }
  } catch {
    // 目录失效时退回 header
  }
  const headerCwd = session?.header?.cwd
  return typeof headerCwd === 'string' && headerCwd !== '' ? headerCwd : undefined
}

export function liveSession(ctx, sessionId) {
  return ctx.get('agents')?.get?.(sessionId)?.session ?? ctx.get('sessions')?.get?.(sessionId)
}

/** 一个会话自己的状态文件。 */
export function statusAbsolutePath(cwd, config, sessionId) {
  return join(cwd, config.statusDir, `${sessionId}.json`)
}

/**
 * 读一个会话自己的状态文件。没有就是没有，不回退到别的会话：
 * 状态严格跟随会话，换了会话不该看到别人的。
 */
export async function readStatusFile(cwd, config, sessionId) {
  try {
    const text = await readFile(statusAbsolutePath(cwd, config, sessionId), 'utf8')
    return { status: normalizeStatus(JSON.parse(text)), raw: text }
  } catch {
    return { status: undefined, raw: '' }
  }
}

/** 同步版本，给每次请求都要跑的系统提示词用。 */
export function readStatusFileSync(cwd, config, sessionId) {
  try {
    return normalizeStatus(JSON.parse(readFileSync(statusAbsolutePath(cwd, config, sessionId), 'utf8')))
  } catch {
    return undefined
  }
}

/** 列出这个目录下所有会话状态文件（调试/以后清理用）。 */
export async function listStatusFiles(cwd, config) {
  try {
    const names = await readdir(join(cwd, config.statusDir))
    return names.filter(name => name.endsWith('.json'))
  } catch {
    return []
  }
}

/** 把模型或客户端给的任意对象收成固定形状；字段缺失就留空，不抛。 */
export function normalizeStatus(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('status 必须是一个对象')
  }
  const text = (input, max) => (typeof input === 'string' ? input.trim().slice(0, max) : '')
  const list = (input, maxItems, maxLength) => {
    if (!Array.isArray(input)) return []
    const out = []
    for (const entry of input) {
      const item = text(entry, maxLength)
      if (item === '') continue
      out.push(item)
      if (out.length >= maxItems) break
    }
    return out
  }
  const decisions = []
  if (Array.isArray(value.decisions)) {
    for (const entry of value.decisions) {
      if (decisions.length >= 10) break
      if (typeof entry === 'string') {
        const item = text(entry, 300)
        if (item !== '') decisions.push({ text: item, why: '' })
        continue
      }
      if (entry === null || typeof entry !== 'object') continue
      const item = text(entry.text, 300)
      if (item === '') continue
      decisions.push({ text: item, why: text(entry.why, 300) })
    }
  }
  return {
    project: text(value.project, 120),
    summary: text(value.summary, 500),
    goal: text(value.goal, 500),
    state: text(value.state, 500),
    doing: list(value.doing, 5, 200),
    todo: list(value.todo, 8, 200),
    decisions,
    rules: list(value.rules, 8, 200),
    next: text(value.next, 500),
    updatedAt: typeof value.updatedAt === 'string' && value.updatedAt !== ''
      ? value.updatedAt.slice(0, 40)
      : new Date().toISOString(),
  }
}

/** 一条消息里可见的文字块。 */
function textOfMessage(message) {
  const content = message?.content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '') {
      parts.push(block.text.trim())
    }
  }
  return parts.join('\n')
}

/** 把会话压成「用户/助手」纯文本；超长时保留开头和结尾。 */
export function transcriptOf(session, maxChars) {
  const messages = typeof session?.deriveMessages === 'function' ? session.deriveMessages() : []
  const lines = []
  for (const message of messages) {
    const text = textOfMessage(message)
    if (text === '') continue
    lines.push((message.role === 'user' ? '用户: ' : '助手: ') + text)
  }
  const all = lines.join('\n\n')
  if (all.length <= maxChars) return all
  const head = Math.floor(maxChars * 0.25)
  const tail = maxChars - head
  return `${all.slice(0, head)}\n\n…（中略）…\n\n${all.slice(-tail)}`
}

/** 模型路由：最近一次请求的配置优先，其次 agent 自己的选项。 */
function modelTarget(agent) {
  let latest
  try {
    latest = agent?.session?.requestHeader?.()?.config
  } catch {
    latest = undefined
  }
  if (typeof latest?.provider === 'string' && typeof latest?.model === 'string'
    && latest.provider !== '' && latest.model !== '') {
    return { provider: latest.provider, model: latest.model }
  }
  const provider = agent?.options?.provider
  const model = agent?.options?.model
  if (typeof provider === 'string' && provider !== '' && typeof model === 'string' && model !== '') {
    return { provider, model }
  }
  return undefined
}

/** 从模型输出里挖出 JSON；前面的解释和 ```json 围栏都容忍。 */
export function parseStatusText(text) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) {
    const preview = String(text).trim().slice(0, 200).replace(/\s+/g, ' ')
    throw new Error(`模型输出里没有 JSON 对象。开头：${preview || '（空）'}`)
  }
  return JSON.parse(text.slice(start, end + 1))
}

/** 调一次模型，返回清洗后的状态。 */
export async function generateStatus(ctx, agent, session, cwd, previous, config) {
  const target = modelTarget(agent)
  if (target === undefined) {
    const error = new Error('这个会话还没有可用的模型路由，先发一条消息再试')
    error.code = 'tidy/no-model'
    throw error
  }
  const transcript = transcriptOf(session, config.maxSourceChars)
  if (transcript.trim() === '') {
    const error = new Error('当前会话还没有可整理的内容')
    error.code = 'tidy/empty'
    throw error
  }
  const llm = ctx.get('llm')
  if (llm === undefined || typeof llm.stream !== 'function') {
    const error = new Error('这个组合里没有 LLM 服务')
    error.code = 'tidy/no-model'
    throw error
  }
  const project = previous?.project || basename(cwd)
  // 摘要永远按这轮对话重写：把旧的带进去，模型多半会照抄一份过期的。
  const previousBody = previous === undefined ? undefined : withoutSummary(previous)
  const prompt = [
    INSTRUCTION,
    '',
    `项目名：${project}`,
    previousBody === undefined ? '' : `上一版状态（合并后输出新版）：\n${JSON.stringify(previousBody, null, 2)}`,
    '',
    '对话：',
    transcript,
  ].join('\n')

  let text = ''
  let failure
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs)
  try {
    for await (const chunk of llm.stream({
      provider: target.provider,
      model: target.model,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      maxTokens: config.maxTokens,
      sessionId: session.id,
      signal: controller.signal,
    })) {
      if (chunk.type === 'text-delta') text += chunk.text
      if (chunk.type === 'finish'
        && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted' || chunk.reason?.kind === 'max-tokens')) {
        failure = chunk.reason
      }
    }
  } catch (error) {
    if (controller.signal.aborted) {
      const timeout = new Error(`整理超时：${Math.round(config.timeoutMs / 1000)} 秒内模型没有返回`)
      timeout.code = 'tidy/timeout'
      throw timeout
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
  if (failure !== undefined) {
    const error = failure.kind === 'max-tokens'
      ? new Error('模型输出被 maxTokens 截断，调大 maxTokens 或缩短对话后重试')
      : new Error(`模型调用失败：${failure.kind}`)
    error.code = 'tidy/llm'
    throw error
  }
  const parsed = normalizeStatus(parseStatusText(text))
  parsed.project = parsed.project || project
  parsed.updatedAt = new Date().toISOString()
  return { status: parsed, transcript }
}

/** 原子写一份 JSON：先写临时文件再 rename。 */
async function writeJson(absolute, value) {
  await mkdir(dirname(absolute), { recursive: true })
  const temporary = `${absolute}.tmp-${process.pid}-${Date.now()}`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, absolute)
  return absolute
}

/**
 * 写会话自己的状态；`inheritTo` 指定要一并继承这份状态的新会话。
 * tidy 先用新会话的 id 调这里，再删旧会话，继承就只发生在那一条上。
 */
export async function writeStatusFile(cwd, config, sessionId, status, inheritTo) {
  const absolute = await writeJson(statusAbsolutePath(cwd, config, sessionId), status)
  if (typeof inheritTo === 'string' && SESSION_ID.test(inheritTo) && inheritTo !== sessionId) {
    await writeJson(statusAbsolutePath(cwd, config, inheritTo), status)
  }
  return absolute
}

/** 系统提示词里的一段状态；没有文件就什么都不加。 */
export function renderStatusPrompt(status) {
  if (status === undefined) return ''
  const lines = ['## 项目状态（本会话上次整理）']
  if (status.project) lines.push(`- 项目：${status.project}`)
  if (status.goal) lines.push(`- 目标：${status.goal}`)
  if (status.state) lines.push(`- 当前：${status.state}`)
  if (status.doing.length > 0) lines.push(`- 在做：${status.doing.join('；')}`)
  if (status.todo.length > 0) lines.push(`- 待办：${status.todo.join('；')}`)
  if (status.decisions.length > 0) {
    lines.push(`- 决策：${status.decisions.map(entry => entry.why === '' ? entry.text : `${entry.text}（${entry.why}）`).join('；')}`)
  }
  if (status.rules.length > 0) lines.push(`- 规则：${status.rules.join('；')}`)
  if (status.next) lines.push(`- 下一步：${status.next}`)
  lines.push('', '这份状态是上次整理的结果。继续工作前先按它对齐；阶段结束用 /tidy 更新。')
  return lines.join('\n')
}

/** 写 JSON 响应；socket 已断开时吞掉。 */
function send(res, status, body) {
  try {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    res.end(JSON.stringify(body))
  } catch {
    // socket gone
  }
}

function fromOwnPage(req) {
  const site = req.headers['sec-fetch-site']
  return site === undefined || site === 'same-origin'
}

function isJsonRequest(req) {
  const raw = req.headers['content-type']
  if (typeof raw !== 'string') return false
  return raw.split(';', 1)[0].trim().toLowerCase() === 'application/json'
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('request body too large')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  return text === '' ? {} : JSON.parse(text)
}

async function readRequest(req, res) {
  if (req.method !== 'POST') {
    send(res, 405, { error: 'POST only' })
    return undefined
  }
  if (!fromOwnPage(req) || req.headers['x-dsh-project'] !== '1') {
    send(res, 403, { error: 'cross-origin request refused' })
    return undefined
  }
  if (!isJsonRequest(req)) {
    send(res, 415, { error: 'Content-Type must be application/json' })
    return undefined
  }
  try {
    return await readJsonBody(req)
  } catch {
    send(res, 400, { error: 'malformed JSON body' })
    return undefined
  }
}

function resolveTarget(ctx, res, sessionId) {
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) {
    send(res, 400, { error: 'invalid sessionId' })
    return undefined
  }
  const session = liveSession(ctx, sessionId)
  if (session === undefined) {
    send(res, 409, { code: 'session/not-live', error: '会话不在当前进程里，先在界面上打开它' })
    return undefined
  }
  const cwd = cwdOf(ctx, session)
  if (cwd === undefined || !isAbsolute(cwd)) {
    send(res, 409, { code: 'session/no-cwd', error: '会话没有可用的工作目录' })
    return undefined
  }
  return { session, cwd, agent: ctx.get('agents')?.get?.(sessionId) }
}

/** 读旧会话标题：新会话要沿用它，和侧栏重命名取的是同一个来源。 */
function sessionTitleOf(ctx, session) {
  try {
    const title = ctx.get('sessionTitle')?.get?.(session)?.title
    return typeof title === 'string' ? title : ''
  } catch {
    return ''
  }
}

async function handlePlan(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const target = resolveTarget(ctx, res, body.sessionId)
  if (target === undefined) return
  const before = await readStatusFile(target.cwd, config, target.session.id)
  try {
    const { status, transcript } = await generateStatus(ctx, target.agent, target.session, target.cwd, before.status, config)
    send(res, 200, {
      ok: true,
      status,
      previous: before.status ?? null,
      sourceChars: transcript.length,
      workspaceId: workspaceIdFor(ctx, target.cwd),
      cwd: target.cwd,
      title: sessionTitleOf(ctx, target.session),
    })
  } catch (error) {
    if (error?.code === 'tidy/no-model' || error?.code === 'tidy/empty' || error?.code === 'tidy/timeout') {
      send(res, 409, { code: error.code, error: error.message })
      return
    }
    send(res, 502, { code: 'tidy/llm', error: error instanceof Error ? error.message : String(error) })
  }
}

async function handleCommit(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const target = resolveTarget(ctx, res, body.sessionId)
  if (target === undefined) return
  let status
  try {
    status = normalizeStatus(body.status)
  } catch (error) {
    send(res, 400, { code: 'tidy/invalid-status', error: error instanceof Error ? error.message : 'invalid status' })
    return
  }
  status.project = status.project || basename(target.cwd)
  status.updatedAt = new Date().toISOString()
  // 没有新会话就没有继承，这种 commit 不接受：宁可整次失败，也不写一份接不上的状态。
  const newSessionId = body.newSessionId
  if (typeof newSessionId !== 'string' || !SESSION_ID.test(newSessionId)) {
    send(res, 400, { code: 'tidy/invalid-session', error: 'commit requires a valid newSessionId' })
    return
  }
  if (newSessionId === target.session.id) {
    send(res, 400, { code: 'tidy/invalid-session', error: 'newSessionId must differ from the source session' })
    return
  }
  try {
    const absolute = await writeStatusFile(target.cwd, config, target.session.id, status, newSessionId)
    send(res, 200, { ok: true, status, path: absolute, title: sessionTitleOf(ctx, target.session) })
  } catch (error) {
    send(res, 500, { code: 'tidy/write-failed', error: error instanceof Error ? error.message : String(error) })
  }
}

async function handleRead(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const target = resolveTarget(ctx, res, body.sessionId)
  if (target === undefined) return
  const { status, raw } = await readStatusFile(target.cwd, config, target.session.id)
  send(res, 200, {
    ok: true,
    status: status ?? null,
    raw,
    path: statusAbsolutePath(target.cwd, config, target.session.id),
  })
}

/** 挂状态提示词节和三个路由。 */
export function installStatus(ctx, config) {
  const resolved = resolveStatusConfig(config)
  if (typeof ctx.inject === 'function') {
    ctx.inject(['systemPrompt'], (scope) => {
      scope.systemPrompt.section({
        name: SECTION_NAME,
        order: SECTION_ORDER,
        interpolate: false,
        text: (context) => {
          const session = context?.agent?.session
          const cwd = cwdOf(ctx, session)
          if (cwd === undefined || session?.id === undefined) return ''
          return renderStatusPrompt(readStatusFileSync(cwd, resolved, session.id))
        },
      })
    })
  }
  const webServer = ctx.get('webServer')
  if (webServer === undefined) return
  const routes = [
    [PLAN_ROUTE, handlePlan],
    [COMMIT_ROUTE, handleCommit],
    [READ_ROUTE, handleRead],
  ]
  for (const [path, handler] of routes) {
    ctx.effect(() => webServer.register({
      kind: 'exact',
      path,
      handler: (req, res) => {
        void handler(ctx, req, res, resolved).catch((error) => {
          send(res, 500, { error: error instanceof Error ? error.message : String(error) })
        })
      },
    }), `dsh-project: status route ${path}`)
  }
}