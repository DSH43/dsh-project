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

import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'

const BASE_PATH = '/plugins/dsh-project'
const PLAN_ROUTE = BASE_PATH + '/status/plan'
const COMMIT_ROUTE = BASE_PATH + '/status/commit'
const READ_ROUTE = BASE_PATH + '/status/read'
const TODO_LIST_ROUTE = BASE_PATH + '/todos/list'
const TODO_PREPARE_ROUTE = BASE_PATH + '/todos/prepare'
const TODO_CREATE_ROUTE = BASE_PATH + '/todos/create'
const TODO_EDIT_ROUTE = BASE_PATH + '/todos/edit'
const TODO_CLOSE_ROUTE = BASE_PATH + '/todos/close'
const TODO_DELETE_ROUTE = BASE_PATH + '/todos/delete'
const TODO_BIND_ROUTE = BASE_PATH + '/todos/bind'
const MAX_BODY_BYTES = 1024 * 1024
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const TODO_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const SECTION_NAME = 'project:status'
/** 排在人物设定（0）和工作区上下文（100）之后、计划策略（500）之前。 */
const SECTION_ORDER = 120

const DEFAULT_STATUS_DIR = '.dsh/status'
const DEFAULT_TODO_DIR = join(homedir(), '.dsh', 'dsh-project', 'todos')
/** 所有待办共用这一个草稿目录，不按待办 id 分目录。 */
const TODO_WORK_NAME = 'work'
/** 共用目录注册成的工作区标题；侧栏里所有待办会话挂在这个组下。 */
const TODO_WORKSPACE_TITLE = 'todos'
const DEFAULT_MAX_SOURCE_CHARS = 24000
const DEFAULT_MAX_TOKENS = 16384
const DEFAULT_TIMEOUT_MS = 120000
const MAX_SCOPE_ITEMS = 16
/** 单条消息送进提示词的上限：一条 compact 摘要也不能独占输入。 */
const MAX_MESSAGE_CHARS = 6000
const MAX_SCOPE_LENGTH = 500

const INSTRUCTION = [
  '你是项目状态记录员。下面是一件事进行到当前这一轮的对话；把它并进这件事的状态 JSON。只输出 JSON，不要解释，不要代码块。',
  '',
  '这份状态描述整件事，不是描述这一轮：goal 是整件事的最终目标，rules/decisions 是整件事的约束，',
  'state 是整件事当前推进到哪。summary 和 next 才对应轮次：summary 是刚结束这一轮做了什么，',
  'next 是下一轮建议做什么。上一版状态是整件事的底稿，本轮对话只更新它变化的部分，不是每轮',
  '重写一份；已经完成、被否掉、跟本轮无关的东西删掉，仍然成立的原样留下。不复述聊了什么、',
  '不按时间顺序记流水账、不写例子和原话。字段填不满就空着，不要为了凑数编内容。',
  '',
  '字段要求（都往短里写）：',
  '- goal：整件事的最终目标，一句话，不超过 40 字。跨轮稳定：上一版说的是整件事就原样保留，只有对话表明方向变了才改；上一版只是某一轮的任务，就提升成整件事的目标。必填；不要把这一轮的结论当 goal。',
  '- state：整件事当前的状态，一句话，不超过 60 字：整体推进到哪、卡在哪、处于什么阶段。在上一版基础上更新，不是这一轮的小结；上一版只是某一轮的小结，就改写成整件事的现状。',
  '- summary：刚结束的这一轮做了什么，80-150 字，一段连贯的话：做了什么、结论是什么、停在哪。只写这一轮，不写更早的轮次，也不能照抄上一版。必填。',
  '- todo：整件事还没做完的事，最多 3 条，每条不超过 40 字；没有就空数组。',
  '- decisions：仍然有效的决策，最多 5 条，每项 {"text":"…","why":"…"}，各不超过 60 字；被否掉的不写。',
  '- rules：必须遵守的规则，最多 5 条，每条不超过 40 字。',
  '- next：下一轮建议从哪开始，一句话，不超过 40 字。',
  '- scope：这件事真正要读写的目录，绝对路径，最多 16 条。只写对话里明确出现过、或者你确定要反复访问的目录；不确定就不写，不要写单个文件。',
].join('\n')

/**
 * 交给模型的上一版状态：只清空轮次字段（summary、next），goal/state 留着当底稿。
 * goal 是整件事的目标、state 是整件事的现状，本来就该跨轮沿用；把它们清空，模型只能拿这一轮的
 * 对话现造，几轮下来 goal 就成了上一轮的总结。summary/next 描述的就是刚过去的一轮，留旧值模型
 * 会照抄，所以清空但保留键——删键会让模型跟着漏字段。
 */
function previousForPrompt(status) {
  return { ...status, summary: '', next: '' }
}

/** summary 漏掉时用当前进展兜底，接续那句话不能空着。 */
function derivedSummary(status) {
  const head = status.state !== '' ? status.state : status.goal
  const tail = status.next === '' ? '' : `下一步：${status.next}`
  return [head, tail].filter(part => part !== '').join('；').slice(0, 500)
}

function positiveInt(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

/** 状态相关的配置；statusDir 必须相对，todoDir 走全局绝对路径。 */
export function resolveStatusConfig(config) {
  const source = config !== null && typeof config === 'object' ? config : {}
  const raw = typeof source.statusDir === 'string' && source.statusDir.trim() !== ''
    ? source.statusDir.trim()
    : DEFAULT_STATUS_DIR
  if (isAbsolute(raw)) throw new Error('statusDir 必须是相对路径')
  const clean = normalize(raw)
  if (clean === '..' || clean.startsWith('..' + sep)) throw new Error('statusDir 不能跳出会话目录')
  const rawTodo = typeof source.todoDir === 'string' && source.todoDir.trim() !== ''
    ? source.todoDir.trim()
    : DEFAULT_TODO_DIR
  return {
    statusDir: clean,
    todoDir: isAbsolute(rawTodo) ? normalize(rawTodo) : DEFAULT_TODO_DIR,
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

/** 范围只收绝对路径的目录；填了文件就换成它所在的目录，重复的去掉。 */
export function normalizeScope(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    let item = entry.trim().slice(0, MAX_SCOPE_LENGTH)
    if (item === '' || !isAbsolute(item)) continue
    // 权限按目录发：填了文件就并到它所在的目录，范围里只留目录。
    try {
      if (statSync(item).isFile()) item = dirname(item)
    } catch {
      // 路径还不存在，当目录用
    }
    item = item.replace(/\/+$/, '') || '/'
    if (out.indexOf(item) >= 0) continue
    out.push(item)
    if (out.length >= MAX_SCOPE_ITEMS) break
  }
  return out
}

/** 一个 todo 的落盘路径；id 已经过正则校验，不会有路径分隔符。 */
function todoPath(config, id) {
  return join(config.todoDir, id + '.json')
}

/** 所有待办共用的草稿目录：会话 cwd 用它，不按待办分目录。 */
export function todoWorkDir(config) {
  return join(config.todoDir, TODO_WORK_NAME)
}

/** 共用目录的真实路径；目录不在就返回空串。 */
function realTodoWorkDir(config) {
  try {
    return realpathSync.native(todoWorkDir(config))
  } catch {
    return ''
  }
}

/** 建出共用目录并返回真实路径；建不出来就退回原路径。 */
async function ensureTodoWorkDir(config) {
  const cwd = todoWorkDir(config)
  try {
    await mkdir(cwd, { recursive: true })
    return realpathSync.native(cwd)
  } catch {
    return cwd
  }
}

/** workspaceRegistry 是可选的：没这个服务时待办退回到「只建目录」，不阻断创建。 */
function workspaceRegistryOf(ctx) {
  try {
    const registry = typeof ctx?.get === 'function' ? ctx.get('workspaceRegistry') : undefined
    return registry !== undefined && registry !== null && typeof registry.create === 'function'
      ? registry
      : undefined
  } catch {
    return undefined
  }
}

/**
 * 保证待办共用的工作区存在：目录就是 todoDir 下的 work。
 *
 * 为什么要挂工作区：dsh 的空会话只有在「属于某个工作区」时才允许输入，
 * 没有工作区的空会话会要求用户先选文件夹，选中之后 dsh 会另建一条会话，
 * 待办手里那条就被丢下了。所有待办共用这一个目录，不按待办再摊一份。
 *
 * 幂等：目录和注册都在就复用（registry.create 按 realpath 去重）。
 * 复用不会改标题，所以老版本存下来的「待办」在这里顺手改成英文。
 * 任何一步失败都返回 ''，调用方退回老行为。
 *
 * @param {object} ctx - host context。
 * @param {{todoDir: string}} config - 已解析的状态配置。
 * @returns {Promise<string>} 工作区 id；拿不到就是 ''。
 */
export async function ensureTodoWorkspace(ctx, config) {
  const registry = workspaceRegistryOf(ctx)
  if (registry === undefined) return ''
  try {
    await mkdir(todoWorkDir(config), { recursive: true })
    const cwd = realpathSync.native(todoWorkDir(config))
    const workspace = await registry.create(cwd, TODO_WORKSPACE_TITLE)
    if (workspace !== undefined && workspace !== null
      && workspace.title !== TODO_WORKSPACE_TITLE
      && typeof workspace.setTitle === 'function') {
      try {
        await workspace.setTitle(TODO_WORKSPACE_TITLE)
      } catch {
        // 改不动就留旧标题，不影响待办本身
      }
    }
    return typeof workspace?.id === 'string' ? workspace.id : ''
  } catch {
    return ''
  }
}

/**
 * 启动时校准共用工作区：有未完成的待办就建出来；没有待办、工作区上也没有
 * 会话时收掉，免得删完临时会话后侧栏一直挂一个空组。老版本存下来的「待办」
 * 标题在这一步改成 todos。失败不算故障，下次打开待办列表还会再试。
 */
async function reconcileTodoWorkspace(ctx, config) {
  try {
    const todos = await listTodos(config)
    if (todos.some(todo => todo.status === 'open')) {
      await ensureTodoWorkspace(ctx, config)
      return
    }
    const sharedId = sharedWorkspaceId(ctx, config)
    if (sharedId !== '' && !workspaceHasSessions(ctx, sharedId)) await dropTodoWorkspace(ctx, sharedId)
  } catch {
    // 标题没改过来、空工作区没收回都不算故障
  }
}

/** 共用工作区的 id；工作区还没建就是 ''。 */
function sharedWorkspaceId(ctx, config) {
  const cwd = realTodoWorkDir(config)
  return cwd === '' ? '' : workspaceIdFor(ctx, cwd)
}

/**
 * 共用工作区里还有会话吗？临时会话不写待办记录，所以「一条待办都不剩」
 * 不再等于「工作区没人用」；拆之前必须再看一眼工作区上的会话。
 * 读不出来时按「有」处理，宁可留一个空工作区。
 */
function workspaceHasSessions(ctx, workspaceId) {
  try {
    const registry = workspaceRegistryOf(ctx)
    if (registry === undefined) return false
    let workspace
    if (typeof registry.get === 'function') {
      workspace = registry.get(workspaceId)
    } else if (typeof registry.list === 'function') {
      // 老注册表没有 get：按 id 在列表里找。
      for (const item of registry.list()) {
        if (item.id === workspaceId) {
          workspace = item
          break
        }
      }
    } else {
      return true
    }
    const ids = workspace !== undefined && workspace !== null ? workspace.sessionIds : undefined
    return Array.isArray(ids) && ids.length > 0
  } catch {
    return true
  }
}

/** 老记录按待办 id 建过 `<todoDir>/<id>/work`；返回那个目录，不是就不管。 */
function legacyTodoDir(config, todo) {
  if (typeof todo.cwd !== 'string' || todo.cwd === '') return ''
  const dir = join(config.todoDir, todo.id)
  return todo.cwd === join(dir, TODO_WORK_NAME) ? dir : ''
}

/**
 * 老待办把会话开在自己的 `<id>/work` 里，还各占一个工作区。升级后统一挪到
 * 共用目录：记录改指共用目录和工作区，旧工作区注销，旧目录在会话不在时清掉。
 * 只处理 open 的；已完成的没有会话，留着不碍事。
 */
async function migrateTodo(ctx, config, todo) {
  if (todo.status !== 'open') return todo
  const cwd = await ensureTodoWorkDir(config)
  // 先保证共用工作区在，顺带把老版本的「待办」标题改成英文；已迁移的记录也走这一步。
  const workspaceId = await ensureTodoWorkspace(ctx, config)
  const sharedId = sharedWorkspaceId(ctx, config)
  if (todo.cwd === cwd && todo.workspaceId !== '' && todo.workspaceId === sharedId) return todo
  const next = normalizeTodo({
    ...todo,
    cwd,
    workspaceId: workspaceId === '' ? todo.workspaceId : workspaceId,
  })
  if (next.cwd === todo.cwd && next.workspaceId === todo.workspaceId) return todo
  try {
    await writeJson(todoPath(config, todo.id), next)
  } catch {
    return todo
  }
  const dir = legacyTodoDir(config, todo)
  if (dir === '') return next
  if (todo.workspaceId !== '' && todo.workspaceId !== next.workspaceId) {
    await dropTodoWorkspace(ctx, todo.workspaceId)
  }
  // 会话还活着就别删目录：它的 cwd 指着这里。
  if (liveSession(ctx, todo.sessionId) === undefined) {
    try {
      await rm(dir, { recursive: true, force: true })
    } catch {
      // 删不掉就留着，反正在 ~/.dsh 下面
    }
  }
  return next
}

/** 删掉待办的工作区；工作区早没了也算成功。 */
async function dropTodoWorkspace(ctx, workspaceId) {
  const registry = workspaceRegistryOf(ctx)
  if (registry === undefined || typeof workspaceId !== 'string' || workspaceId === '') return
  if (typeof registry.delete !== 'function') return
  try {
    await registry.delete(workspaceId)
  } catch {
    // 删不掉就留在侧栏，用户可以手动删
  }
}

/** 读一条 todo；不存在或坏了都返回 undefined。 */
export async function readTodo(config, id) {
  if (typeof id !== 'string' || !TODO_ID.test(id)) return undefined
  try {
    return normalizeTodo(JSON.parse(await readFile(todoPath(config, id), 'utf8')))
  } catch {
    return undefined
  }
}

/** 列出全部 todo，最近更新的排前面。 */
export async function listTodos(config) {
  try {
    const names = await readdir(config.todoDir)
    const todos = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      try {
        todos.push(normalizeTodo(JSON.parse(await readFile(join(config.todoDir, name), 'utf8'))))
      } catch {
        // 坏文件不拖垮整个列表
      }
    }
    return todos.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
  } catch {
    return []
  }
}

/** 按当前会话找它所属的 todo。 */
export async function findTodoBySession(config, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  const todos = await listTodos(config)
  return todos.find(todo => todo.sessionId === sessionId)
}

/** 同步版本，给每一步都要跑的系统提示词用。 */
export function findTodoBySessionSync(config, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  try {
    for (const name of readdirSync(config.todoDir)) {
      if (!name.endsWith('.json')) continue
      try {
        const todo = normalizeTodo(JSON.parse(readFileSync(join(config.todoDir, name), 'utf8')))
        if (todo.sessionId === sessionId) return todo
      } catch {
        // 坏文件跳过
      }
    }
  } catch {
    // todo 目录还没建
  }
  return undefined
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
      if (decisions.length >= 5) break
      if (typeof entry === 'string') {
        const item = text(entry, 120)
        if (item !== '') decisions.push({ text: item, why: '' })
        continue
      }
      if (entry === null || typeof entry !== 'object') continue
      const item = text(entry.text, 120)
      if (item === '') continue
      decisions.push({ text: item, why: text(entry.why, 120) })
    }
  }
  return {
    project: text(value.project, 120),
    summary: text(value.summary, 300),
    goal: text(value.goal, 200),
    state: text(value.state, 300),
    doing: list(value.doing, 3, 120),
    todo: list(value.todo, 3, 120),
    decisions,
    rules: list(value.rules, 5, 120),
    next: text(value.next, 200),
    scope: normalizeScope(value.scope),
    updatedAt: typeof value.updatedAt === 'string' && value.updatedAt !== ''
      ? value.updatedAt.slice(0, 40)
      : new Date().toISOString(),
  }
}

/** todo 记录：状态字段全收，另加身份、归属会话、草稿目录和工作范围。 */
export function normalizeTodo(value) {
  const base = normalizeStatus(value)
  const id = typeof value.id === 'string' ? value.id.trim().slice(0, 80) : ''
  const title = typeof value.title === 'string' ? value.title.trim().slice(0, 120) : ''
  const sessionId = typeof value.sessionId === 'string' ? value.sessionId.trim().slice(0, 200) : ''
  const cwd = typeof value.cwd === 'string' && isAbsolute(value.cwd) ? value.cwd.slice(0, 1000) : ''
  const workspaceId = typeof value.workspaceId === 'string' ? value.workspaceId.trim().slice(0, 200) : ''
  return {
    id,
    title: title === '' ? '未命名待办' : title,
    status: value.status === 'done' ? 'done' : 'open',
    sessionId,
    cwd,
    workspaceId,
    ...base,
    createdAt: typeof value.createdAt === 'string' && value.createdAt !== ''
      ? value.createdAt.slice(0, 40)
      : new Date().toISOString(),
    closedAt: typeof value.closedAt === 'string' ? value.closedAt.slice(0, 40) : '',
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
    const raw = textOfMessage(message)
    if (raw === '') continue
    const text = raw.length > MAX_MESSAGE_CHARS
      ? raw.slice(0, MAX_MESSAGE_CHARS) + '…（这条太长，后面截掉）'
      : raw
    // compact 留下的检查点是一条 user 消息，别让它冒充用户发言。
    const speaker = message?.source?.kind === 'compact-checkpoint'
      ? '更早对话的摘要'
      : (message.role === 'user' ? '用户' : '助手')
    lines.push(speaker + ': ' + text)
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

/**
 * 抽状态前固定先让 dsh 的 compact 压一遍：它专门干这个，摘要质量比我们自己截断好，
 * 之后抽状态只要读摘要和最近的尾巴，输入小、耗时短，也不会把输出撑爆。
 * 没东西可压（返回 null）、服务不在、或者失败，都安静退回整段截断。
 */
async function compactFirst(ctx, agent, config) {
  const compaction = typeof ctx?.get === 'function' ? ctx.get('compaction') : undefined
  if (compaction === undefined || compaction === null || typeof compaction.compactNow !== 'function') {
    return 'unavailable'
  }
  if (agent === undefined || agent === null) return 'no-agent'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs)
  try {
    const result = await compaction.compactNow(agent, controller.signal)
    // null 表示没有可压的范围，不算失败。
    return result === null ? 'nothing' : ''
  } catch (error) {
    const reason = error?.code !== undefined ? String(error.code) : (error instanceof Error ? error.message : String(error))
    try {
      ctx?.logger?.warn?.('[dsh-project] compact before tidy failed: %s', reason)
    } catch {
      // 日志失败不算故障
    }
    return 'failed:' + reason
  } finally {
    clearTimeout(timer)
  }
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
  // 固定先压再抽：compact 留下的摘要就是整体观点，状态只在这上面做。
  const compacted = await compactFirst(ctx, agent, config)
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
  const project = previous?.project || previous?.title || basename(cwd)
  // 整件事的 goal/state 进底稿，模型在上面更新；轮次的 summary/next 清空，避免照抄过期内容。
  const previousBody = previous === undefined ? undefined : previousForPrompt(previous)
  const prompt = [
    INSTRUCTION,
    '',
    `项目名：${project}`,
    previousBody === undefined ? '' : `上一版状态（整件事的底稿；summary 和 next 已清空，按这段对话重写）：\n${JSON.stringify(previousBody, null, 2)}`,
    '',
    '对话：',
    transcript,
    '',
    '输出前自查：summary 必须是一段 80-150 字的接续摘要，写清这一轮做了什么、结论是什么、停在哪；不能为空，也不能照抄上一版。',
    'goal 和 state 写整件事，不是这一轮：上一版说的是整件事就沿用，只是某一轮的任务或进度就提升到整件事，方向和进展真变了才改。',
  ].join('\n')

  let attempt
  try {
    attempt = await runStatusModel(llm, target, session, prompt, config.maxTokens, config.timeoutMs)
  } catch (error) {
    // 超时不再干等第二次：有上一版就沿用它，没有就拼一段草稿，总之别卡死。
    if (error?.code === 'tidy/timeout') return { ...fallbackStatus(previous, project, transcript, 'timeout'), transcript, compacted }
    throw error
  }
  // 输出额度被推理吃掉：加一倍预算再要一次，通常就够写到 JSON 结尾了。
  if (attempt.failure?.kind === 'max-tokens') {
    try {
      const retry = await runStatusModel(
        llm, target, session, prompt, Math.max(config.maxTokens * 2, 32768), config.timeoutMs,
      )
      if (retry.failure === undefined) attempt = retry
    } catch {
      // 重试也失败就按截断处理
    }
  }
  if (attempt.failure !== undefined && attempt.failure.kind !== 'max-tokens') {
    const error = new Error(`模型调用失败：${attempt.failure.kind}`)
    error.code = 'tidy/llm'
    throw error
  }
  let parsed
  try {
    parsed = normalizeStatus(parseStatusText(attempt.text))
  } catch {
    // 输出被截断/解析不了不直接报死：降级成草稿，预览里能改。
    return { ...fallbackStatus(previous, project, transcript, 'truncated'), transcript, compacted }
  }
  parsed.project = parsed.project || project
  // 模型偶尔会漏掉 scope：上一版还在用的路径不能因为一次输出缺失就丢。
  if (parsed.scope.length === 0 && Array.isArray(previous?.scope) && previous.scope.length > 0) {
    parsed.scope = normalizeScope(previous.scope)
  }
  if (parsed.summary === '') parsed.summary = derivedSummary(parsed)
  parsed.updatedAt = new Date().toISOString()
  return { status: parsed, transcript, compacted }
}

/** 跑一次模型；超时转成 tidy/timeout，其它错误原样抛。 */
async function runStatusModel(llm, target, session, prompt, maxTokens, timeoutMs) {
  let text = ''
  let failure
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    for await (const chunk of llm.stream({
      provider: target.provider,
      model: target.model,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      maxTokens,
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
      const timeout = new Error(`整理超时：${Math.round(timeoutMs / 1000)} 秒内模型没有返回`)
      timeout.code = 'tidy/timeout'
      throw timeout
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
  return { text, failure }
}

/**
 * 模型这轮没给出可用状态：有上一版就沿用它，没有就把对话尾巴拼成一段能改的草稿。
 * 宁可给一份不完美的、看得见可编辑的状态，也不弹一个死错误。
 */
function fallbackStatus(previous, project, transcript, reason) {
  if (previous !== undefined) {
    return { status: degradedStatus(previous, project), degraded: reason }
  }
  const tail = transcript.slice(-600).trim()
  const status = normalizeStatus({
    project,
    summary: tail.slice(-400),
    state: tail.slice(-200),
    updatedAt: new Date().toISOString(),
  })
  return { status, degraded: 'fallback' }
}

/** 模型这轮没产出可用状态时，沿上一版继续：摘要有就重写，没有就用当前结论兜底。 */
function degradedStatus(previous, project) {
  const status = normalizeStatus({ ...previous, summary: '' })
  status.project = status.project || project
  status.summary = derivedSummary(status) || (typeof previous?.summary === 'string' ? previous.summary : '')
  status.updatedAt = new Date().toISOString()
  return status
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

/**
 * 把 tidy 出来的新会话从「空白草稿」变成普通会话。
 *
 * dsh 判定一个会话是不是 blank，只看 `sessionListMetadata` 这个投影：它由
 * `turn/start` 事件翻成 false，别的事件都翻不动。blank 的会话显示居中的输入框
 * （hero），用户想接着刚才的项目往下聊，但整块界面像还没开始。
 *
 * 这里补一对空的 turn 边界（start + end），会话就不再是草稿：输入框落到底部，
 * 侧栏按标题显示而不是「新会话」。空的 turn 不带任何消息，不进模型历史，
 * 对话内容仍然是干净的。
 *
 * 回合号用 0，不能用 1。新会话的 agent 在 `agents.create` 那一刻就按当时的
 * `turnBoundary.lastTurn`（0）冻结了下一个回合号，补完再开回合它照样从 1 开始。
 * 这里写 1 就会和真回合撞号，聊天时间线按回合号聚合，真回合会被前面那个
 * 「已完成」的空回合盖成已结束、折叠掉。0 不会和任何真回合撞。
 *
 * 会话已经有回合（`lastTurn > 0`）或有一个没闭合的回合就跳过：那时它本来
 * 就不是草稿，再插一个回合 0 会把它后面的编号搅乱。
 *
 * @param {object} ctx - host context。
 * @param {string} sessionId - 刚建出来的新会话。
 * @returns {boolean} 是否补上了这对事件。
 */
export function markSessionContinued(ctx, sessionId) {
  const session = liveSession(ctx, sessionId)
  if (session === undefined || typeof session.append !== 'function') return false
  try {
    const boundary = ctx.get('agents')?.turnBoundaryOf?.(session)
    if (boundary !== undefined && boundary !== null) {
      if (boundary.openTurnStartSeq !== null && boundary.openTurnStartSeq !== undefined) return false
      if (Number.isFinite(boundary.lastTurn) && boundary.lastTurn > 0) return false
    }
  } catch {
    // 拿不到投影就按空会话处理，下面 append 失败会走 catch
  }
  try {
    session.append([
      ['turn/start', { turn: 0 }],
      ['turn/end', { turn: 0, reason: { kind: 'completed' } }],
    ])
    return true
  } catch (error) {
    // 会话还没进入可写状态：跳过就好，界面退回 hero，不影响状态写入。
    ctx.logger?.warn?.(`[dsh-project] mark session ${sessionId} continued failed: ${String(error)}`)
    return false
  }
}

/** 系统提示词里的一段状态；没有文件就什么都不加。 */
export function renderStatusPrompt(status) {
  if (status === undefined) return ''
  const lines = ['## 项目状态（本会话上次整理）']
  if (status.project) lines.push(`- 项目：${status.project}`)
  // 整件事的目标和现状排在前面，轮次信息（上一轮、下一步）跟在后面。
  if (status.goal) lines.push(`- 整体目标：${status.goal}`)
  if (status.state) lines.push(`- 当前状态：${status.state}`)
  // 接续摘要以前塞在会话的第一句话里，现在归状态文件：新会话不带任何对话消息。
  if (status.summary) lines.push(`- 上一轮：${status.summary}`)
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

/** todo 版状态：标题和工作范围排在最前，模型先知道自己在为哪件事干活。 */
export function renderTodoPrompt(todo) {
  if (todo === undefined) return ''
  const lines = ['## 待办状态（本会话上次整理）']
  lines.push(`- 待办：${todo.title}`)
  if (todo.goal) lines.push(`- 整体目标：${todo.goal}`)
  if (todo.state) lines.push(`- 当前状态：${todo.state}`)
  if (todo.summary) lines.push(`- 上一轮：${todo.summary}`)
  if (todo.doing.length > 0) lines.push(`- 在做：${todo.doing.join('；')}`)
  if (todo.todo.length > 0) lines.push(`- 待办项：${todo.todo.join('；')}`)
  if (todo.decisions.length > 0) {
    lines.push(`- 决策：${todo.decisions.map(entry => entry.why === '' ? entry.text : `${entry.text}（${entry.why}）`).join('；')}`)
  }
  if (todo.rules.length > 0) lines.push(`- 规则：${todo.rules.join('；')}`)
  if (todo.scope.length > 0) lines.push(`- 工作范围：${todo.scope.join('；')}`)
  if (todo.next) lines.push(`- 下一步：${todo.next}`)
  lines.push(
    '',
    '范围之外的文件不要碰；需要新路径就自己用绝对路径访问，并在下次 /tidy 时写进范围。',
    '这份状态是上次整理的结果。继续工作前先按它对齐；阶段结束用 /tidy 更新。',
  )
  return lines.join('\n')
}

/** 会话 → 已授权目录。同一个会话对象只授权一次，换会话重新来。 */
const GRANTED_ROOTS = new WeakMap()

/**
 * 把 todo 范围里的目录加成这个会话的可写根。
 * 只按目录授权，文件条目授权父目录；目录已不存在就跳过，不阻断提示词。
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context。
 * @param {{id: string}} session - 活着的会话。
 * @param {string[]} scope - 绝对路径列表。
 */
export function grantScope(ctx, session, scope) {
  if (session === undefined || session === null) return
  const policy = ctx.get('sandboxPolicy')
  if (policy === undefined || typeof policy.registerWritableRoot !== 'function') return
  let granted = GRANTED_ROOTS.get(session)
  if (granted === undefined) {
    granted = new Set()
    GRANTED_ROOTS.set(session, granted)
  }
  for (const entry of scope) {
    try {
      const resolved = realpathSync.native(entry)
      const target = statSync(resolved).isDirectory() ? resolved : dirname(resolved)
      if (granted.has(target)) continue
      policy.registerWritableRoot(session, target)
      granted.add(target)
    } catch {
      // 路径不存在、没权限：跳过这一条
    }
  }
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
  // 老待办先并到共用目录，再给新会话挑工作区，免得 tidy 又开回旧目录。
  let todo = await findTodoBySession(config, target.session.id)
  if (todo !== undefined) todo = await migrateTodo(ctx, config, todo)
  const before = todo !== undefined
    ? todo
    : (await readStatusFile(target.cwd, config, target.session.id)).status
  try {
    const { status, transcript, degraded, compacted } = await generateStatus(ctx, target.agent, target.session, target.cwd, before, config)
    send(res, 200, {
      ok: true,
      status,
      previous: before ?? null,
      // 模型没给出可用状态、沿用了上一版时告诉客户端，预览里挂一条提示。
      degraded: degraded ?? null,
      // compact 没跑成时的原因，调试和降级提示都用得上。
      compacted: compacted ?? '',
      sourceChars: transcript.length,
      // 待办也报自己的 workspaceId：整理要换会话，新会话得开在同一个工作区里，
      // 否则又回到「空会话要求选文件夹」那条路。
      workspaceId: todo === undefined ? workspaceIdFor(ctx, target.cwd) : (todo.workspaceId || undefined),
      cwd: target.cwd,
      title: todo !== undefined ? todo.title : sessionTitleOf(ctx, target.session),
      todoId: todo?.id ?? null,
      todoCwd: todo?.cwd ?? null,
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
  // 没有新会话就没有继承，这种 commit 不接受：宁可整次失败，也不写一份接不上的状态。
  const newSessionId = body.newSessionId
  if (typeof newSessionId !== 'string' || !SESSION_ID.test(newSessionId)) {
    send(res, 400, { code: 'tidy/invalid-session', error: 'commit requires a valid newSessionId' })
    return
  }
  let status
  try {
    status = normalizeStatus(body.status)
  } catch (error) {
    send(res, 400, { code: 'tidy/invalid-status', error: error instanceof Error ? error.message : 'invalid status' })
    return
  }
  if (status.summary === '') status.summary = derivedSummary(status)
  status.updatedAt = new Date().toISOString()

  // 待办按自己的记录校验，不要求旧会话还活着：预览看久了，会话可能已经被回收。
  const requestedTodo = typeof body.todoId === 'string' && body.todoId !== ''
  if (requestedTodo) {
    const todo = await readTodo(config, body.todoId)
    if (todo === undefined) {
      send(res, 404, { code: 'todo/not-found', error: '待办不存在' })
      return
    }
    if (typeof body.sessionId !== 'string' || body.sessionId !== todo.sessionId) {
      send(res, 409, { code: 'todo/session-mismatch', error: '这条待办当前不属于这个会话' })
      return
    }
    if (newSessionId === todo.sessionId) {
      send(res, 400, { code: 'tidy/invalid-session', error: 'newSessionId must differ from the source session' })
      return
    }
    await writeTodoCommit(ctx, res, config, todo, status, newSessionId)
    return
  }

  const target = resolveTarget(ctx, res, body.sessionId)
  if (target === undefined) return
  if (newSessionId === target.session.id) {
    send(res, 400, { code: 'tidy/invalid-session', error: 'newSessionId must differ from the source session' })
    return
  }
  // 没带 todoId 但会话绑着待办：按待办写，别落进旧的 per-session 路径。
  const bound = await findTodoBySession(config, target.session.id)
  if (bound !== undefined) {
    await writeTodoCommit(ctx, res, config, bound, status, newSessionId)
    return
  }
  status.project = status.project || basename(target.cwd)
  try {
    const absolute = await writeStatusFile(target.cwd, config, target.session.id, status, newSessionId)
    // 新会话已经带上状态，别再让它停在居中的空白草稿界面。
    markSessionContinued(ctx, newSessionId)
    send(res, 200, { ok: true, status, path: absolute, title: sessionTitleOf(ctx, target.session) })
  } catch (error) {
    send(res, 500, { code: 'tidy/write-failed', error: error instanceof Error ? error.message : String(error) })
  }
}

/** 把新状态写回待办，并把归属会话换成新会话。 */
async function writeTodoCommit(ctx, res, config, todo, status, newSessionId) {
  try {
    const next = normalizeTodo({
      ...todo,
      ...status,
      id: todo.id,
      title: todo.title,
      cwd: todo.cwd,
      sessionId: newSessionId,
      status: 'open',
      // 项目名是身份，模型漏掉就沿用旧的，不让一次空输出把它清空。
      project: status.project || todo.project || todo.title,
      // 用户或模型没给 scope 就沿用旧范围，不能因为一次空输出把授权清掉。
      scope: status.scope.length > 0 ? status.scope : todo.scope,
      updatedAt: new Date().toISOString(),
    })
    const absolute = await writeJson(todoPath(config, todo.id), next)
    const live = liveSession(ctx, newSessionId)
    if (live !== undefined) grantScope(ctx, live, next.scope)
    // 和普通会话一样：整理完的新会话直接进入对话界面，不再停在居中草稿。
    markSessionContinued(ctx, newSessionId)
    send(res, 200, { ok: true, status: next, path: absolute, title: todo.title, todoId: todo.id })
  } catch (error) {
    send(res, 500, { code: 'tidy/write-failed', error: error instanceof Error ? error.message : String(error) })
  }
}

async function handleRead(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const target = resolveTarget(ctx, res, body.sessionId)
  if (target === undefined) return
  const todo = await findTodoBySession(config, target.session.id)
  if (todo !== undefined) {
    send(res, 200, {
      ok: true,
      status: todo,
      raw: JSON.stringify(todo, null, 2),
      path: todoPath(config, todo.id),
      todoId: todo.id,
    })
    return
  }
  const { status, raw } = await readStatusFile(target.cwd, config, target.session.id)
  send(res, 200, {
    ok: true,
    status: status ?? null,
    raw,
    path: statusAbsolutePath(target.cwd, config, target.session.id),
  })
}

/** todo 的 id 只用来寻址文件，时间戳加随机后缀足够避免撞车。 */
function newTodoId() {
  return 'todo-' + Date.now().toString(36) + '-' + randomBytes(4).toString('hex')
}

async function handleTodoList(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const stored = await listTodos(config)
  // 老待办各占一个 `<id>/work` 目录和工作区；列表时统一挪到共用目录。
  // 顺带保证共用工作区在，会话不会被 dsh 要求选文件夹。
  const todos = []
  for (let index = 0; index < stored.length; index++) {
    todos.push(await migrateTodo(ctx, config, stored[index]))
  }
  // 共用目录也告诉客户端：没绑待办的会话按这个 cwd 归到「临时」一组。
  const cwd = await ensureTodoWorkDir(config)
  send(res, 200, { ok: true, todos, cwd })
}

async function handleTodoPrepare(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const id = newTodoId()
  let cwd = todoWorkDir(config)
  try {
    await mkdir(cwd, { recursive: true })
    // 目录、工作区路径、会话 cwd 必须是同一个字符串，dsh 才认这条会话
    // 属于这个工作区；先过一遍 realpath 把符号链接拉平。
    cwd = realpathSync.native(cwd)
  } catch (error) {
    send(res, 500, { code: 'todo/prepare-failed', error: error instanceof Error ? error.message : String(error) })
    return
  }
  const workspaceId = await ensureTodoWorkspace(ctx, config)
  send(res, 200, { ok: true, id, cwd, workspaceId })
}

async function handleTodoCreate(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (!TODO_ID.test(id)) {
    send(res, 400, { code: 'todo/invalid-id', error: 'invalid todo id' })
    return
  }
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  if (!SESSION_ID.test(sessionId)) {
    send(res, 400, { code: 'todo/invalid-session', error: 'invalid sessionId' })
    return
  }
  if (await readTodo(config, id) !== undefined) {
    send(res, 409, { code: 'todo/exists', error: '待办已存在' })
    return
  }
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : ''
  // 所有待办共用一个目录：客户端传的 cwd 只作参考，不另开目录。
  let workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim().slice(0, 200) : ''
  if (workspaceId === '') workspaceId = await ensureTodoWorkspace(ctx, config)
  // 记录里的 cwd、工作区路径、会话 cwd 要是同一个字符串，先拉平符号链接。
  const cwd = await ensureTodoWorkDir(config)
  const now = new Date().toISOString()
  const todo = normalizeTodo({
    id,
    title: title === '' ? '未命名待办' : title,
    status: 'open',
    sessionId,
    cwd,
    workspaceId,
    scope: body.scope,
    project: title,
    createdAt: now,
    updatedAt: now,
  })
  todo.project = todo.project || todo.title
  try {
    await writeJson(todoPath(config, id), todo)
    send(res, 200, { ok: true, todo })
  } catch (error) {
    send(res, 500, { code: 'todo/create-failed', error: error instanceof Error ? error.message : String(error) })
  }
}

/** 编辑一条待办：标题和文件范围。会话、状态、目录都不动。 */
async function handleTodoEdit(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const todo = await readTodo(config, typeof body.todoId === 'string' ? body.todoId : '')
  if (todo === undefined) {
    send(res, 404, { code: 'todo/not-found', error: '待办不存在' })
    return
  }
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : ''
  if (title === '') {
    send(res, 400, { code: 'todo/invalid-title', error: '标题不能为空' })
    return
  }
  // 没带 scope 就保留原范围；带了就整份替换，空数组表示清空。
  let scope = todo.scope
  if (body.scope !== undefined) {
    if (!Array.isArray(body.scope)) {
      send(res, 400, { code: 'todo/invalid-scope', error: '范围必须是绝对路径数组' })
      return
    }
    for (const entry of body.scope) {
      if (typeof entry === 'string' && entry.trim() !== '' && !isAbsolute(entry.trim())) {
        send(res, 400, { code: 'todo/invalid-scope', error: '范围只收绝对路径：' + entry.trim() })
        return
      }
    }
    scope = normalizeScope(body.scope)
  }
  const next = normalizeTodo({
    ...todo,
    title,
    // project 是提示词里显示的项目名，跟着标题走，免得两处对不上。
    project: title,
    scope,
    updatedAt: new Date().toISOString(),
  })
  try {
    await writeJson(todoPath(config, todo.id), next)
    // 改完范围立刻给活着的会话补授权，不用等下一次提示词组装。
    const live = liveSession(ctx, todo.sessionId)
    if (live !== undefined) grantScope(ctx, live, next.scope)
    send(res, 200, { ok: true, todo: next })
  } catch (error) {
    send(res, 500, { code: 'todo/edit-failed', error: error instanceof Error ? error.message : String(error) })
  }
}

async function handleTodoClose(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const todo = await readTodo(config, typeof body.todoId === 'string' ? body.todoId : '')
  if (todo === undefined) {
    send(res, 404, { code: 'todo/not-found', error: '待办不存在' })
    return
  }
  const now = new Date().toISOString()
  // 共用工作区别的待办还在用，不能跟着关；只有老记录自带的工作区才注销。
  const sharedId = sharedWorkspaceId(ctx, config)
  if (todo.workspaceId !== '' && todo.workspaceId !== sharedId) await dropTodoWorkspace(ctx, todo.workspaceId)
  const next = normalizeTodo({ ...todo, workspaceId: '', status: 'done', closedAt: now, updatedAt: now })
  try {
    await writeJson(todoPath(config, todo.id), next)
    send(res, 200, { ok: true, todo: next })
  } catch (error) {
    send(res, 500, { code: 'todo/close-failed', error: error instanceof Error ? error.message : String(error) })
  }
}

/**
 * 彻底删掉一条待办：记录、草稿目录、工作区。
 * 会话由客户端删（和关闭同一条顺序：先删记录再删会话，失败只留孤儿会话）。
 * 记录不存在的重跑也算成功，准备到一半就放弃时用它收尾。
 */
async function handleTodoDelete(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const id = typeof body.todoId === 'string' ? body.todoId.trim() : ''
  if (!TODO_ID.test(id)) {
    send(res, 400, { code: 'todo/invalid-id', error: 'invalid todo id' })
    return
  }
  const todo = await readTodo(config, id)
  const requested = typeof body.workspaceId === 'string' ? body.workspaceId.trim().slice(0, 200) : ''
  const legacyWorkspace = todo !== undefined && todo.workspaceId !== '' ? todo.workspaceId : requested
  try {
    await rm(todoPath(config, id), { force: true })
    // 老记录按 id 建过草稿目录；共用目录不在这里，删不到。
    await rm(join(config.todoDir, id), { recursive: true, force: true })
  } catch (error) {
    send(res, 500, { code: 'todo/delete-failed', error: error instanceof Error ? error.message : String(error) })
    return
  }
  const sharedId = sharedWorkspaceId(ctx, config)
  if (legacyWorkspace !== '' && legacyWorkspace !== sharedId) await dropTodoWorkspace(ctx, legacyWorkspace)
  // 一条待办都不剩、工作区上也没有临时会话时，才把共用工作区收掉。
  if (sharedId !== '' && (await listTodos(config)).length === 0 && !workspaceHasSessions(ctx, sharedId)) {
    await dropTodoWorkspace(ctx, sharedId)
  }
  send(res, 200, { ok: true, removed: todo !== undefined })
}

/** 会话没了但待办还在：重新建一条会话再绑回来，范围跟着走。 */
async function handleTodoBind(ctx, req, res, config) {
  const body = await readRequest(req, res)
  if (body === undefined) return
  const todo = await readTodo(config, typeof body.todoId === 'string' ? body.todoId : '')
  if (todo === undefined) {
    send(res, 404, { code: 'todo/not-found', error: '待办不存在' })
    return
  }
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  if (!SESSION_ID.test(sessionId)) {
    send(res, 400, { code: 'todo/invalid-session', error: 'invalid sessionId' })
    return
  }
  const cwd = await ensureTodoWorkDir(config)
  const workspaceId = (await ensureTodoWorkspace(ctx, config)) || todo.workspaceId
  // 老记录自带的工作区跟着这次重绑一起注销。
  if (todo.workspaceId !== '' && todo.workspaceId !== workspaceId) {
    await dropTodoWorkspace(ctx, todo.workspaceId)
  }
  const next = normalizeTodo({
    ...todo,
    sessionId,
    cwd,
    workspaceId,
    updatedAt: new Date().toISOString(),
  })
  try {
    await writeJson(todoPath(config, todo.id), next)
    const live = liveSession(ctx, sessionId)
    if (live !== undefined) grantScope(ctx, live, next.scope)
    send(res, 200, { ok: true, todo: next })
  } catch (error) {
    send(res, 500, { code: 'todo/bind-failed', error: error instanceof Error ? error.message : String(error) })
  }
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
          if (session?.id === undefined) return ''
          const todo = findTodoBySessionSync(resolved, session.id)
          if (todo !== undefined) {
            try {
              grantScope(ctx, session, todo.scope)
            } catch {
              // 授权失败不挡提示词，模型照常知道范围
            }
            return renderTodoPrompt(todo)
          }
          const cwd = cwdOf(ctx, session)
          if (cwd === undefined || !isAbsolute(cwd)) return ''
          return renderStatusPrompt(readStatusFileSync(cwd, resolved, session.id))
        },
      })
    })
  }
  const webServer = ctx.get('webServer')
  if (webServer === undefined) return
  // 启动时把共用工作区的标题校准一次：不打开待办列表也能在侧栏看到 todos。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['workspaceRegistry'], () => {
      void reconcileTodoWorkspace(ctx, resolved)
    })
  }
  const routes = [
    [PLAN_ROUTE, handlePlan],
    [COMMIT_ROUTE, handleCommit],
    [READ_ROUTE, handleRead],
    [TODO_LIST_ROUTE, handleTodoList],
    [TODO_PREPARE_ROUTE, handleTodoPrepare],
    [TODO_CREATE_ROUTE, handleTodoCreate],
    [TODO_EDIT_ROUTE, handleTodoEdit],
    [TODO_CLOSE_ROUTE, handleTodoClose],
    [TODO_DELETE_ROUTE, handleTodoDelete],
    [TODO_BIND_ROUTE, handleTodoBind],
  ]
  for (const [path, handler] of routes) {
    ctx.effect(() => webServer.register({
      kind: 'exact',
      path,
      handler: (req, res) => {
        // 返回 promise：测试里 await 这个 handler 才能等到响应写完。
        return handler(ctx, req, res, resolved).catch((error) => {
          send(res, 500, { error: error instanceof Error ? error.message : String(error) })
        })
      },
    }), `dsh-project: status route ${path}`)
  }
}
