/**
 * Host 半边的集成测试：用假 ctx 跑通提示词注册和 HTTP 路由。
 * 运行：node test-host.mjs
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { apply } from './host.js'

const failures = []
async function test(name, fn) {
  try {
    await fn()
    console.log('ok   ' + name)
  } catch (error) {
    failures.push({ name, error })
    console.log('FAIL ' + name)
    console.log(error?.stack ?? String(error))
  }
}

const root = mkdtempSync(join(tmpdir(), 'dsh-context-host-'))

const workspacePath = join(root, 'workspace')
mkdirSync(workspacePath, { recursive: true })
const workspace = realpathSync.native(workspacePath)
const session = { id: 'session-1', header: { cwd: workspace } }
const sections = new Map()
const routes = new Map()
const taps = []

const systemPrompt = {
  section(config) {
    sections.set(config.name, config)
    return () => sections.delete(config.name)
  },
  async assemble(context) {
    return {
      sections: [...sections.values()].map(config => ({ name: config.name, text: config.text(context) })),
    }
  },
}

/** 假的工作区注册表：够跑通 create / get / delete / list 和标题、会话绑定。 */
const workspaceRecords = new Map()
const grantedRoots = []
const listeners = new Map()
const compactionCalls = []
let compactionResult = { shadowedSeqs: [] }
let workspaceSeq = 0
function workspaceEntity(record) {
  return {
    id: record.id,
    path: record.path,
    get title() { return record.title },
    async setTitle(title) { record.title = title },
    async attachSession(sessionId) {
      if (!record.sessions.includes(sessionId)) record.sessions.push(sessionId)
    },
    record,
  }
}
const workspaceRegistry = {
  list() {
    return [
      { path: workspace, title: '测试工作区' },
      ...[...workspaceRecords.values()].map(record => ({ path: record.path, title: record.title })),
    ]
  },
  async create(path, title) {
    for (const record of workspaceRecords.values()) {
      if (record.path === path) return workspaceEntity(record)
    }
    const record = { id: 'ws-' + (++workspaceSeq), path, title: title ?? '', sessions: [] }
    workspaceRecords.set(record.id, record)
    return workspaceEntity(record)
  },
  get(id) {
    const record = workspaceRecords.get(id)
    return record === undefined ? undefined : workspaceEntity(record)
  },
  async delete(id) {
    return workspaceRecords.delete(id)
  },
}

const ctx = {
  get(name) {
    if (name === 'webServer') {
      return {
        register(route) {
          routes.set(route.path, route.handler)
          return () => {}
        },
        tapIndex(transform) {
          taps.push(transform)
          return () => {}
        },
      }
    }
    if (name === 'workspaceRegistry') return workspaceRegistry
    if (name === 'sandboxPolicy') {
      return {
        registerWritableRoot(session, directory) {
          grantedRoots.push({ sessionId: session?.id, directory })
          return () => {}
        },
      }
    }
    if (name === 'workingDirectory') return { get: () => workspace }
    if (name === 'sessions') return { get: id => (id === 'session-1' ? session : undefined) }
    if (name === 'agents') return { get: id => (id === 'session-1' ? { id, session } : undefined) }
    if (name === 'systemPrompt') return systemPrompt
    if (name === 'compaction') {
      return {
        async compactIfNeeded(agent, trigger) {
          compactionCalls.push({ agent, trigger })
          return compactionResult
        },
      }
    }
    return undefined
  },
  on(event, listener) {
    if (!listeners.has(event)) listeners.set(event, [])
    listeners.get(event).push(listener)
    return () => {
      const list = listeners.get(event) ?? []
      const index = list.indexOf(listener)
      if (index >= 0) list.splice(index, 1)
    }
  },
  inject(names, callback) {
    if (names.includes('systemPrompt')) callback({ systemPrompt })
  },
  effect(fn) {
    const disposer = fn()
    return disposer
  },
  logger: { error() {}, warn() {} },
}

function request(method, url, body, headers = { 'x-dsh-project': '1' }) {
  const req = body === undefined
    ? { method, url, headers }
    : Object.assign(
      Readable.from([Buffer.from(JSON.stringify(body), 'utf8')]),
      { method, url, headers: Object.assign({ 'content-type': 'application/json' }, headers) },
    )
  const result = { status: 0, headers: {}, body: '' }
  const res = {
    writeHead(status, headers) {
      result.status = status
      result.headers = headers
    },
    end(payload) {
      result.body = payload
    },
  }
  return { req, res, result }
}

function parseResult(result) {
  try {
    return JSON.parse(result.body)
  } catch {
    throw new Error('response is not JSON: ' + result.body)
  }
}

await test('registers the prompt section and routes', () => {
  apply(ctx, { file: '.dsh/context.md', maxChars: 4000, todoDir: join(root, 'todos') })
  assert.ok(sections.has('workspace:context'))
  assert.equal(sections.get('workspace:context').order, 100)
  assert.ok(routes.has('/plugins/dsh-project/context'))
  assert.ok(routes.has('/plugins/dsh-project/preview'))
  assert.ok(routes.has('/plugins/dsh-project/open'))
  assert.ok(routes.has('/plugins/dsh-project/selftest'))
})

await test('compacts once and retries a request the route refused', async () => {
  const handler = (listeners.get('agent/request-error') ?? [])[0]
  assert.equal(typeof handler, 'function', 'request recovery listener registered')
  compactionCalls.length = 0
  const signal = new AbortController().signal
  const agent = { session: { surface: { nodes: [] } } }

  const action = await handler({ agent, failure: { code: 'INVALID_REQUEST', status: 400 }, signal }, async () => 'next')
  assert.deepEqual(action, { kind: 'retry' })
  assert.equal(compactionCalls.length, 1)
  assert.equal(compactionCalls[0].trigger, 'context-overflow')

  const again = await handler({ agent, failure: { code: 'INVALID_REQUEST', status: 400 }, signal }, async () => 'next')
  assert.equal(again, 'next', 'the retry budget is spent')
  assert.equal(compactionCalls.length, 1)

  listeners.get('agent/status')[0]({ agent, status: 'idle' })
  compactionCalls.length = 0
  const nextTurn = await handler({ agent, failure: { code: 'INVALID_REQUEST', status: 400 }, signal }, async () => 'next')
  assert.deepEqual(nextTurn, { kind: 'retry' }, 'a new turn gets a fresh budget')
})

await test('leaves a rejected request that still carries an image to the image-offload seam', async () => {
  const handler = (listeners.get('agent/request-error') ?? [])[0]
  compactionCalls.length = 0
  const agent = {
    session: {
      surface: { nodes: [1] },
      eventAt: () => ({ type: 'user/message' }),
      deriveEventMessage: () => ({ content: [{ type: 'image', attachment: { name: 'shot.png' } }] }),
    },
  }
  const action = await handler(
    { agent, failure: { code: 'INVALID_REQUEST', status: 400 }, signal: new AbortController().signal },
    async () => 'next',
  )
  assert.equal(action, 'next')
  assert.equal(compactionCalls.length, 0)
})

await test('leaves canonical overflow and no-op compaction alone', async () => {
  const handler = (listeners.get('agent/request-error') ?? [])[0]
  const signal = new AbortController().signal
  const agent = { session: { surface: { nodes: [] } } }
  compactionCalls.length = 0
  assert.equal(await handler({ agent, failure: { code: 'CONTEXT_WINDOW_EXCEEDED' }, signal }, async () => 'next'), 'next')
  assert.equal(compactionCalls.length, 0)

  compactionResult = null
  assert.equal(await handler({ agent, failure: { code: 'INVALID_REQUEST', status: 400 }, signal }, async () => 'next'), 'next')
  assert.equal(compactionCalls.length, 1, 'a compaction that finds no range does not retry blind')
  compactionResult = { shadowedSeqs: [] }
})

await test('injects the route base into index.html', () => {
  const html = taps[0]('<html><head></head><body></body></html>')
  assert.match(html, /dsh-project-base/)
  assert.doesNotMatch(html, /token/)
})

await test('rejects a request without the same-origin header', async () => {
  const { req, res, result } = request('GET', '/plugins/dsh-project/context', undefined, {})
  await routes.get('/plugins/dsh-project/context')(req, res)
  assert.equal(result.status, 403)
  assert.equal(parseResult(result).ok, false)
})

await test('reads an empty context and returns the template', async () => {
  const { req, res, result } = request('GET', '/plugins/dsh-project/context?session=session-1')
  await routes.get('/plugins/dsh-project/context')(req, res)
  const payload = parseResult(result)
  assert.equal(result.status, 200)
  assert.equal(payload.ok, true)
  assert.equal(payload.context.exists, false)
  assert.equal(payload.workspace.title, '测试工作区')
  assert.match(payload.template, /## 定位与目标/)
})

let savedVersion = ''

await test('saves content and injects it into the system prompt', async () => {
  const content = '# 工作区上下文\n\n## 定位与目标\n- 测试工作区，验证注入。\n'
  const { req, res, result } = request('POST', '/plugins/dsh-project/context', {
    session: 'session-1',
    content,
    baseVersion: '',
  })
  await routes.get('/plugins/dsh-project/context')(req, res)
  const payload = parseResult(result)
  assert.equal(result.status, 200)
  assert.equal(payload.ok, true)
  assert.equal(payload.context.exists, true)
  assert.equal(payload.context.filledCount, 1)
  savedVersion = payload.context.version

  const prompt = sections.get('workspace:context').text({ agent: { session } })
  assert.match(prompt, /## 项目上下文：测试工作区/)
  assert.match(prompt, /测试工作区，验证注入/)
})

await test('rejects a stale base version with 409 and returns the disk content', async () => {
  const { req, res, result } = request('POST', '/plugins/dsh-project/context', {
    session: 'session-1',
    content: '# 覆盖',
    baseVersion: 'stale',
  })
  await routes.get('/plugins/dsh-project/context')(req, res)
  const payload = parseResult(result)
  assert.equal(result.status, 409)
  assert.equal(payload.code, 'conflict')
  assert.match(payload.current.context.content, /测试工作区，验证注入/)
})

await test('keeps the workspace context out of todo sessions', async () => {
  const todos = join(root, 'todos')
  const work = join(todos, 'todo-1', 'work')
  mkdirSync(work, { recursive: true })
  writeFileSync(join(todos, 'todo-1.json'), JSON.stringify({
    id: 'todo-1', title: '待办一', status: 'open', sessionId: 'session-todo-1', cwd: work, scope: [],
  }))
  const todoSession = { id: 'session-todo-1', header: { cwd: work } }
  assert.equal(sections.get('workspace:context').text({ agent: { session: todoSession } }), '')

  const { req, res, result } = request('GET', '/plugins/dsh-project/preview?session=session-todo-1&cwd=' + encodeURIComponent(work))
  await routes.get('/plugins/dsh-project/preview')(req, res)
  const payload = parseResult(result)
  assert.equal(payload.prompt, '')
  assert.equal(payload.exists, false)
})

await test('prepares one shared workspace for every todo', async () => {
  // 老版本把共用工作区的标题写成「待办」，升级后第一次 prepare 就该改成英文。
  const shared = join(realpathSync.native(join(root, 'todos')), 'work')
  mkdirSync(shared, { recursive: true })
  await workspaceRegistry.create(shared, '待办')

  const first = request('POST', '/plugins/dsh-project/todos/prepare', { title: '新待办' })
  await routes.get('/plugins/dsh-project/todos/prepare')(first.req, first.res)
  const a = parseResult(first.result)
  assert.equal(a.ok, true)
  assert.ok(a.id.startsWith('todo-'))
  assert.ok(existsSync(a.cwd), 'shared draft directory exists')
  assert.equal(a.cwd, shared)
  const record = workspaceRecords.get(a.workspaceId)
  assert.ok(record !== undefined, 'workspace registered for the shared directory')
  assert.equal(record.path, a.cwd)
  assert.equal(record.title, 'todos')

  const second = request('POST', '/plugins/dsh-project/todos/prepare', { title: '另一条' })
  await routes.get('/plugins/dsh-project/todos/prepare')(second.req, second.res)
  const b = parseResult(second.result)
  assert.equal(b.cwd, a.cwd, 'every todo shares one directory')
  assert.equal(b.workspaceId, a.workspaceId, 'every todo shares one workspace')
})

await test('edits title and scope in one call, then deletes the todo', async () => {
  const prepared = request('POST', '/plugins/dsh-project/todos/prepare', { title: '待改名' })
  await routes.get('/plugins/dsh-project/todos/prepare')(prepared.req, prepared.res)
  const data = parseResult(prepared.result)

  const created = request('POST', '/plugins/dsh-project/todos/create', {
    id: data.id,
    title: '待改名',
    sessionId: 'session-todo-2',
    cwd: data.cwd,
    workspaceId: data.workspaceId,
    scope: [],
  })
  await routes.get('/plugins/dsh-project/todos/create')(created.req, created.res)
  assert.equal(parseResult(created.result).ok, true)
  const stored = JSON.parse(readFileSync(join(root, 'todos', data.id + '.json'), 'utf8'))
  assert.equal(stored.workspaceId, data.workspaceId)
  assert.equal(stored.cwd, data.cwd)

  const scope = [join(root, 'workspace')]
  const edited = request('POST', '/plugins/dsh-project/todos/edit', { todoId: data.id, title: '改好了', scope })
  await routes.get('/plugins/dsh-project/todos/edit')(edited.req, edited.res)
  const editedPayload = parseResult(edited.result)
  assert.equal(editedPayload.ok, true)
  assert.equal(editedPayload.todo.title, '改好了')
  assert.equal(editedPayload.todo.project, '改好了')
  assert.deepEqual(editedPayload.todo.scope, scope)
  const afterEdit = JSON.parse(readFileSync(join(root, 'todos', data.id + '.json'), 'utf8'))
  assert.equal(afterEdit.title, '改好了')
  assert.deepEqual(afterEdit.scope, scope)
  // 共用工作区的标题不跟着某一条待办改。
  assert.equal(workspaceRecords.get(data.workspaceId).title, 'todos')

  const relative = request('POST', '/plugins/dsh-project/todos/edit', { todoId: data.id, title: '改好了', scope: ['relative/path'] })
  await routes.get('/plugins/dsh-project/todos/edit')(relative.req, relative.res)
  assert.equal(relative.result.status, 400)

  const empty = request('POST', '/plugins/dsh-project/todos/edit', { todoId: data.id, title: '  ' })
  await routes.get('/plugins/dsh-project/todos/edit')(empty.req, empty.res)
  assert.equal(empty.result.status, 400)

  const deleted = request('POST', '/plugins/dsh-project/todos/delete', { todoId: data.id })
  await routes.get('/plugins/dsh-project/todos/delete')(deleted.req, deleted.res)
  assert.equal(parseResult(deleted.result).ok, true)
  assert.equal(existsSync(join(root, 'todos', data.id + '.json')), false)
  assert.ok(existsSync(data.cwd), 'shared directory survives a todo deletion')
})

await test('moves an old per-todo record onto the shared workspace', async () => {
  assert.ok(existsSync(join(root, 'todos', 'todo-1', 'work')), 'legacy directory exists before the list')
  const listed = request('POST', '/plugins/dsh-project/todos/list', {})
  await routes.get('/plugins/dsh-project/todos/list')(listed.req, listed.res)
  const payload = parseResult(listed.result)
  assert.equal(payload.ok, true)
  const legacy = payload.todos.find(todo => todo.id === 'todo-1')
  assert.ok(legacy !== undefined)
  assert.equal(legacy.cwd, join(realpathSync.native(join(root, 'todos')), 'work'))
  assert.ok(legacy.workspaceId !== '')
  const record = workspaceRecords.get(legacy.workspaceId)
  assert.equal(record.path, legacy.cwd)
  assert.equal(record.title, 'todos')
  const stored = JSON.parse(readFileSync(join(root, 'todos', 'todo-1.json'), 'utf8'))
  assert.equal(stored.cwd, legacy.cwd)
  assert.equal(stored.workspaceId, legacy.workspaceId)
  // 旧会话不在本进程里，旧目录顺手收掉。
  assert.equal(existsSync(join(root, 'todos', 'todo-1')), false)
})

await test('grants the todo scope as writable roots for its session', async () => {
  const dir = join(root, 'scope-dir')
  const file = join(root, 'scope-file.txt')
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, 'scope')
  const work = join(root, 'todos', 'work')
  writeFileSync(join(root, 'todos', 'todo-scope.json'), JSON.stringify({
    id: 'todo-scope',
    title: '带范围的待办',
    status: 'open',
    sessionId: 'session-scope',
    cwd: work,
    workspaceId: '',
    scope: [dir, file],
  }))
  grantedRoots.length = 0
  const prompt = sections.get('project:status').text({ agent: { session: { id: 'session-scope', header: { cwd: work } } } })
  assert.match(prompt, /工作范围：/)
  assert.match(prompt, /scope-dir/)
  // 文件条目按父目录授权，目录条目按自己授权。
  const expected = [realpathSync.native(dir), dirname(realpathSync.native(file))].sort()
  const actual = grantedRoots.map(entry => entry.directory).sort()
  assert.deepEqual(actual, expected)
  assert.ok(grantedRoots.every(entry => entry.sessionId === 'session-scope'))
  rmSync(join(root, 'todos', 'todo-scope.json'), { force: true })
})

await test('previews the rendered prompt', async () => {
  const { req, res, result } = request('GET', '/plugins/dsh-project/preview?session=session-1')
  await routes.get('/plugins/dsh-project/preview')(req, res)
  const payload = parseResult(result)
  assert.equal(payload.ok, true)
  assert.equal(payload.exists, true)
  assert.match(payload.prompt, /使用方式/)
})

await test('selftest assembles the live prompt and finds the section', async () => {
  const { req, res, result } = request('GET', '/plugins/dsh-project/selftest?session=session-1')
  await routes.get('/plugins/dsh-project/selftest')(req, res)
  const payload = parseResult(result)
  assert.equal(payload.ok, true)
  assert.equal(payload.present, true)
  assert.ok(payload.length > 0)
  assert.match(payload.prompt, /测试工作区，验证注入/)
  // 状态节同时报出来：这条会话没有状态文件，节在、文本为空。
  assert.equal(payload.statusPresent, true)
  assert.equal(payload.statusLength, 0)
  assert.equal(payload.statusPrompt, '')
})

await test('selftest reports a cold session without an agent', async () => {
  const { req, res, result } = request('GET', '/plugins/dsh-project/selftest?session=missing')
  await routes.get('/plugins/dsh-project/selftest')(req, res)
  assert.equal(result.status, 404)
  assert.equal(parseResult(result).code, 'no-agent')
})

await test('rejects a cwd that does not exist', async () => {
  const { req, res, result } = request('GET', '/plugins/dsh-project/context' + '&cwd=/definitely/not/here')
  await routes.get('/plugins/dsh-project/context')(req, res)
  assert.equal(result.status, 400)
})

rmSync(root, { recursive: true, force: true })

if (failures.length > 0) {
  console.error('\n' + failures.length + ' test(s) failed')
  process.exit(1)
}
console.log('\nall host tests passed')
