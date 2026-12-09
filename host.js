/**
 * dsh-project 的 Host 半边。
 *
 * 两件事：
 *  1. 把当前工作区的上下文注入每个 Agent 的系统提示词（`workspace:context` 节，
 *     每一步重新读，改了立刻生效）；
 *  2. 给客户端提供同源 HTTP 接口：读、写、预览、自检。
 *
 * 上下文按工作区存放：默认 `<workspace>/.dsh/context.md`。工作区由
 * `ctx.workspaceRegistry` 解析（取会话 cwd 的最长前缀），没有注册记录时退回到
 * 向上查找已有上下文文件，再退回会话目录本身。
 *
 * webServer 注册同源路由；请求必须带自定义头，跨站请求会被浏览器的 CORS
 * 预检挡住。写路径永远由服务端解析，客户端只传会话和内容，不能指定任意路径。
 */

export const name = 'dsh-project'

/** webServer 是路由载体；systemPrompt 用可选注入另行挂载。 */
export const inject = ['webServer']

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute } from 'node:path'
import { spawn } from 'node:child_process'
import {
  DEFAULT_FILE,
  DEFAULT_MAX_CHARS,
  MAX_CONTENT_BYTES,
  contextPathFor,
  hasInjectableText,
  parseContext,
  renderContextPrompt,
  resolveWorkspaceRoot,
  sectionGuide,
  TEMPLATE,
  versionOf,
  writeContextFile,
  ContextConflictError,
} from './context.js'
import { installStatus, resolveStatusConfig, findTodoBySessionSync } from './status.js'
import { installRequestRecovery } from './recovery.js'

const BASE_PATH = '/plugins/dsh-project'
const CONTEXT_ROUTE = BASE_PATH + '/context'
const PREVIEW_ROUTE = BASE_PATH + '/preview'
const OPEN_ROUTE = BASE_PATH + '/open'
const SELFTEST_ROUTE = BASE_PATH + '/selftest'
const SECTION_NAME = 'workspace:context'
const SECTION_ORDER = 100

/**
 * 解析插件配置。不引入 schemastery，缺省值在这里兜住；坏配置回退默认，
 * 不让一个拼错的字段把插件挂掉。
 * @param {unknown} config - loader 传入的 config。
 * @returns {{file: string, maxChars: number}}
 */
function resolveConfig(config) {
  const source = config !== null && typeof config === 'object' ? config : {}
  const file = typeof source.file === 'string' && source.file.trim() !== '' ? source.file.trim() : DEFAULT_FILE
  const maxChars = Number.isFinite(source.maxChars) && source.maxChars > 0 ? Math.floor(source.maxChars) : DEFAULT_MAX_CHARS
  return { file, maxChars }
}

/** 把绝对路径缩成 ~ 开头，界面展示用。 */
function displayPathFor(absolutePath) {
  const home = homedir()
  if (absolutePath === home) return '~'
  if (absolutePath.startsWith(home + '/')) return '~' + absolutePath.slice(home.length)
  return absolutePath
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function sendFailure(res, status, code, message, extra) {
  sendJson(res, status, { ok: false, code, error: message, ...extra })
}

/** 读取 JSON 请求体，上限 2MB。 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    const limit = 2 * 1024 * 1024
    req.on('data', (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buffer.length
      if (total > limit) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

/**
 * 同源校验：客户端必须带一个自定义请求头。跨站 fetch 带上它会触发
 * CORS 预检，而本服务不回应预检，所以浏览器会拦下实际请求；普通表单
 * 也无法伪造这个头。这样不依赖会随页面缓存过期的 token。
 * @param {import('node:http').IncomingMessage} req - 请求。
 * @returns {boolean} 是否放行。
 */
function authorized(req) {
  if (req.headers['x-dsh-project'] !== '1') return false
  const site = req.headers['sec-fetch-site']
  return site === undefined || site === 'same-origin' || site === 'none'
}

function parseUrl(req) {
  try {
    return new URL(String(req.url ?? '/'), 'http://127.0.0.1')
  } catch {
    return new URL('/', 'http://127.0.0.1')
  }
}

/**
 * 建运行时：解析工作区、读文件（带 stat 缓存）、渲染提示词（带版本缓存）。
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context。
 * @param {{file: string, maxChars: number}} config - 已解析配置。
 * @param {unknown} rawConfig - loader 原始配置，待办目录要按它解析。
 */
function createRuntime(ctx, config, rawConfig) {
  /** @type {Map<string, {mtimeMs: number, size: number, exists: boolean, content: string, version: string, bytes: number}>} */
  const fileCache = new Map()
  /** @type {Map<string, {key: string, prompt: string}>} */
  const promptCache = new Map()
  const todoConfig = resolveStatusConfig(rawConfig)

  /** 这条会话是不是某个待办的当前会话。待办不挂工作区，不该读工作区上下文。 */
  function isTodoSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return false
    try {
      return findTodoBySessionSync(todoConfig, sessionId) !== undefined
    } catch {
      return false
    }
  }

  /** 取已注册工作区；服务缺失或读失败时返回空表。 */
  function listWorkspaces() {
    try {
      const registry = ctx.get('workspaceRegistry')
      if (registry === undefined || typeof registry.list !== 'function') return []
      return registry.list().map(workspace => ({ path: workspace.path, title: workspace.title }))
    } catch {
      return []
    }
  }

  /** 取会话当前目录；优先 workingDirectory 的生效值，退回 header。 */
  function cwdFor(session, fallback) {
    if (session !== undefined && session !== null) {
      try {
        const workingDirectory = ctx.get('workingDirectory')
        if (workingDirectory !== undefined && typeof workingDirectory.get === 'function') {
          const current = workingDirectory.get(session)
          if (typeof current === 'string' && current !== '') return current
        }
      } catch {
        // 目录失效时退回 header
      }
      const headerCwd = session.header?.cwd
      if (typeof headerCwd === 'string' && headerCwd !== '') return headerCwd
    }
    return typeof fallback === 'string' && fallback !== '' ? fallback : undefined
  }

  function rootFor(cwd) {
    // 注册表里存的是 realpath；会话目录可能经过软链，先对齐再比前缀。
    let canonical = cwd
    try {
      canonical = realpathSync.native(cwd)
    } catch {
      // 目录暂时不可用时按原样比较，让上层决定是否报错
    }
    return resolveWorkspaceRoot(listWorkspaces(), canonical, config.file)
  }

  /** 带缓存读取上下文；mtime 和大小都没变就不重复读盘。 */
  function cachedContext(absolutePath) {
    let stat
    try {
      stat = statSync(absolutePath)
    } catch {
      fileCache.delete(absolutePath)
      return { exists: false, content: '', version: '', bytes: 0, mtimeMs: 0 }
    }
    if (!stat.isFile()) return { exists: false, content: '', version: '', bytes: 0, mtimeMs: 0 }
    const hit = fileCache.get(absolutePath)
    if (hit !== undefined && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit
    const content = readFileSync(absolutePath, 'utf8')
    const fresh = {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      exists: true,
      content,
      version: versionOf(content),
      bytes: Buffer.byteLength(content, 'utf8'),
    }
    fileCache.set(absolutePath, fresh)
    return fresh
  }

  /** 解析一次目标：会话、cwd、工作区、上下文路径。 */
  function resolveTarget(params) {
    const sessionId = typeof params.session === 'string' ? params.session.trim() : ''
    let session
    if (sessionId !== '') {
      try {
        session = ctx.get('sessions')?.get?.(sessionId)
      } catch {
        session = undefined
      }
    }
    const cwd = cwdFor(session, params.cwd)
    if (typeof cwd !== 'string' || cwd === '' || !isAbsolute(cwd)) {
      const error = new Error('缺少可用的会话目录')
      error.code = 'bad-cwd'
      throw error
    }
    try {
      if (!statSync(cwd).isDirectory()) throw new Error('not a directory')
    } catch {
      const error = new Error('会话目录不存在：' + cwd)
      error.code = 'bad-cwd'
      throw error
    }
    const root = rootFor(cwd)
    const absolutePath = contextPathFor(root.path, config.file)
    return { sessionId, session, cwd, root, absolutePath }
  }

  /** 这一轮应该注入的提示词。没有 Agent、没有文件或内容为空都返回空串。 */
  function promptFor(assembleContext) {
    const session = assembleContext?.agent?.session
    if (session === undefined || session === null) return ''
    if (isTodoSession(session.id)) return ''
    let cwd
    try {
      cwd = cwdFor(session)
    } catch {
      return ''
    }
    if (typeof cwd !== 'string' || cwd === '' || !isAbsolute(cwd)) return ''
    let root
    try {
      root = rootFor(cwd)
    } catch {
      return ''
    }
    let absolutePath
    try {
      absolutePath = contextPathFor(root.path, config.file)
    } catch {
      return ''
    }
    const record = cachedContext(absolutePath)
    if (!record.exists || !hasInjectableText(record.content)) return ''
    const key = [record.version, root.title, config.maxChars].join('|')
    const hit = promptCache.get(absolutePath)
    if (hit !== undefined && hit.key === key) return hit.prompt
    const prompt = renderContextPrompt({
      workspaceTitle: root.title,
      file: config.file,
      contextPath: absolutePath,
      content: record.content,
      maxChars: config.maxChars,
    })
    promptCache.set(absolutePath, { key, prompt })
    return prompt
  }

  return { config, listWorkspaces, cwdFor, rootFor, cachedContext, resolveTarget, promptFor, isTodoSession }
}

/**
 * 挂系统提示词节。注册在 `ctx.inject(['systemPrompt'])` 的子 fiber 上：
 * 没有 systemPrompt 的组合里插件其余功能照常可用。
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context。
 * @param {ReturnType<typeof createRuntime>} runtime - 运行时。
 */
function installPrompt(ctx, runtime) {
  if (typeof ctx.inject !== 'function') return
  ctx.inject(['systemPrompt'], (scope) => {
    scope.systemPrompt.section({
      name: SECTION_NAME,
      order: SECTION_ORDER,
      interpolate: false,
      text: (context) => runtime.promptFor(context),
    })
  })
}

/** 用系统默认应用打开文件（detached，不阻塞请求）。 */
function openWithLocalApp(absolutePath) {
  const platform = process.platform
  let command
  let args
  if (platform === 'darwin') {
    command = 'open'
    args = [absolutePath]
  } else if (platform === 'win32') {
    command = process.env.COMSPEC || 'cmd.exe'
    args = ['/c', 'start', '', absolutePath]
  } else {
    command = 'xdg-open'
    args = [absolutePath]
  }
  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' })
    child.unref()
    return true
  } catch {
    return false
  }
}

function payloadFor(target, record, config) {
  const parsed = parseContext(record.content)
  return {
    ok: true,
    workspace: {
      title: target.root.title,
      path: target.root.path,
      displayPath: displayPathFor(target.root.path),
      registered: target.root.registered,
      cwd: target.cwd,
    },
    context: {
      file: config.file,
      absolutePath: target.absolutePath,
      displayPath: displayPathFor(target.absolutePath),
      exists: record.exists,
      injectable: hasInjectableText(record.content),
      content: record.content,
      version: record.version,
      bytes: record.bytes,
      mtimeMs: record.mtimeMs,
      filledCount: parsed.filledCount,
      totalSections: sectionGuide().length,
    },
    sections: sectionGuide(),
    template: TEMPLATE,
    maxChars: config.maxChars,
  }
}

/** GET /context：读当前工作区的上下文和结构状态。 */
function handleContextGet(runtime, req, res) {
  const url = parseUrl(req)
  if (!authorized(req)) {
    sendFailure(res, 403, 'forbidden', 'same-origin request required')
    return
  }
  let target
  try {
    target = runtime.resolveTarget({
      session: url.searchParams.get('session') ?? '',
      cwd: url.searchParams.get('cwd') ?? '',
    })
  } catch (error) {
    sendFailure(res, 400, error?.code ?? 'bad-request', error instanceof Error ? error.message : String(error))
    return
  }
  const record = runtime.cachedContext(target.absolutePath)
  sendJson(res, 200, payloadFor(target, record, runtime.config))
}

/** POST /context：保存内容，支持版本冲突检测。 */
async function handleContextPost(runtime, req, res) {
  if (!authorized(req)) {
    sendFailure(res, 403, 'forbidden', 'same-origin request required')
    return
  }
  let body
  try {
    body = await readJsonBody(req)
  } catch {
    sendFailure(res, 400, 'bad-json', 'invalid json body')
    return
  }
  const content = typeof body?.content === 'string' ? body.content : ''
  if (Buffer.byteLength(content, 'utf8') > MAX_CONTENT_BYTES) {
    sendFailure(res, 413, 'too-large', '上下文超过 1MB，无法保存')
    return
  }
  let target
  try {
    target = runtime.resolveTarget({
      session: typeof body?.session === 'string' ? body.session : '',
      cwd: typeof body?.cwd === 'string' ? body.cwd : '',
    })
  } catch (error) {
    sendFailure(res, 400, error?.code ?? 'bad-request', error instanceof Error ? error.message : String(error))
    return
  }
  const baseVersion = typeof body?.baseVersion === 'string' ? body.baseVersion : undefined
  try {
    const record = writeContextFile(target.absolutePath, content, baseVersion)
    sendJson(res, 200, payloadFor(target, record, runtime.config))
  } catch (error) {
    if (error instanceof ContextConflictError) {
      sendJson(res, 409, {
        ok: false,
        code: 'conflict',
        error: '上下文已被其他窗口或外部编辑器修改',
        current: payloadFor(target, error.current, runtime.config),
      })
      return
    }
    sendFailure(res, 500, error?.code ?? 'write-failed', error instanceof Error ? error.message : String(error))
  }
}

/** GET /preview：返回真正会注入系统提示词的文本，供页面核对。 */
function handlePreview(runtime, req, res) {
  const url = parseUrl(req)
  if (!authorized(req)) {
    sendFailure(res, 403, 'forbidden', 'same-origin request required')
    return
  }
  let target
  try {
    target = runtime.resolveTarget({
      session: url.searchParams.get('session') ?? '',
      cwd: url.searchParams.get('cwd') ?? '',
    })
  } catch (error) {
    sendFailure(res, 400, error?.code ?? 'bad-request', error instanceof Error ? error.message : String(error))
    return
  }
  if (runtime.isTodoSession(target.sessionId)) {
    // 待办会话不注入工作区上下文，预览也照实返回空。
    sendJson(res, 200, { ok: true, prompt: '', chars: 0, exists: false, version: '' })
    return
  }
  const record = runtime.cachedContext(target.absolutePath)
  const prompt = record.exists
    ? renderContextPrompt({
        workspaceTitle: target.root.title,
        file: runtime.config.file,
        contextPath: target.absolutePath,
        content: record.content,
        maxChars: runtime.config.maxChars,
      })
    : ''
  sendJson(res, 200, { ok: true, prompt, chars: prompt.length, exists: record.exists, version: record.version })
}

/** POST /open：用系统默认应用打开上下文文件。 */
function handleOpen(runtime, req, res) {
  const url = parseUrl(req)
  if (!authorized(req)) {
    sendFailure(res, 403, 'forbidden', 'same-origin request required')
    return
  }
  let target
  try {
    target = runtime.resolveTarget({
      session: url.searchParams.get('session') ?? '',
      cwd: url.searchParams.get('cwd') ?? '',
    })
  } catch (error) {
    sendFailure(res, 400, error?.code ?? 'bad-request', error instanceof Error ? error.message : String(error))
    return
  }
  if (!existsSync(target.absolutePath)) {
    sendFailure(res, 404, 'not-found', '上下文文件还不存在，先保存一次')
    return
  }
  const opened = openWithLocalApp(target.absolutePath)
  sendJson(res, opened ? 200 : 500, opened ? { ok: true } : { ok: false, code: 'open-failed', error: '打开失败' })
}

/**
 * GET /selftest：对活会话实际组装一次系统提示词，确认 `workspace:context` 和
 * `project:status` 两节都在、注入长度和文本对得上。用于安装后的验证，
 * 不触发模型请求。
 */
async function handleSelftest(ctx, req, res) {
  const url = parseUrl(req)
  if (!authorized(req)) {
    sendFailure(res, 403, 'forbidden', 'same-origin request required')
    return
  }
  const sessionId = url.searchParams.get('session') ?? ''
  let agent
  try {
    agent = ctx.get('agents')?.get?.(sessionId)
  } catch {
    agent = undefined
  }
  if (agent === undefined || agent === null) {
    sendFailure(res, 404, 'no-agent', '会话没有活着的 Agent，换个正在运行的会话再试')
    return
  }
  const systemPrompt = ctx.get('systemPrompt')
  if (systemPrompt === undefined || typeof systemPrompt.assemble !== 'function') {
    sendFailure(res, 503, 'no-system-prompt', 'systemPrompt 服务不可用')
    return
  }
  try {
    const assembly = await systemPrompt.assemble({ agent, scope: agent })
    const section = assembly.sections.find(item => item.name === SECTION_NAME)
    // 状态节由 status.js 注册；单独报出来，接续摘要这类内容能直接核对。
    const status = assembly.sections.find(item => item.name === 'project:status')
    sendJson(res, 200, {
      ok: true,
      present: section !== undefined,
      length: section?.text.length ?? 0,
      prompt: section?.text ?? '',
      statusPresent: status !== undefined,
      statusLength: status?.text.length ?? 0,
      statusPrompt: status?.text ?? '',
    })
  } catch (error) {
    sendFailure(res, 500, 'assemble-failed', error instanceof Error ? error.message : String(error))
  }
}

/**
 * 插件入口：装提示词节和 HTTP 路由，并在 index.html 注入路由前缀。
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context。
 * @param {unknown} config - loader 传入的 config。
 */
export function apply(ctx, config) {
  // 请求被路由拒收时的压缩重试，不依赖 webServer，先挂。
  ctx.effect(() => installRequestRecovery(ctx), 'dsh-project: request recovery')
  const webServer = ctx.get('webServer')
  if (webServer === undefined) {
    console.warn('[dsh-project] webServer 服务不可用，跳过挂载')
    return
  }
  const options = resolveConfig(config)
  const runtime = createRuntime(ctx, options, config)

  installPrompt(ctx, runtime)
  installStatus(ctx, config)

  ctx.effect(() => webServer.tapIndex((html) => {
    const meta = '<meta name="dsh-project-base" content="' + BASE_PATH + '">'
    if (html.includes('</head>')) return html.replace('</head>', meta + '</head>')
    return html + meta
  }), 'dsh-project: index meta tap')

  const routes = [
    [CONTEXT_ROUTE, (req, res) => req.method === 'POST' ? handleContextPost(runtime, req, res) : handleContextGet(runtime, req, res)],
    [PREVIEW_ROUTE, (req, res) => void handlePreview(runtime, req, res)],
    [OPEN_ROUTE, (req, res) => void handleOpen(runtime, req, res)],
    [SELFTEST_ROUTE, (req, res) => void handleSelftest(ctx, req, res)],
  ]
  for (const [path, handler] of routes) {
    ctx.effect(() => webServer.register({ kind: 'exact', path, handler }), 'dsh-project: route ' + path)
  }
}
