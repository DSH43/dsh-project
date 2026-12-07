/** dsh-project host 半的单元测试：假 ctx + 假 HTTP + 假 LLM，验证生成、落盘、读回、提示词注入。 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const { installStatus, parseStatusText, transcriptOf, normalizeScope, normalizeStatus } = await import('./status.js')

const SESSION_ID = 'session-tidy-1'

function request(body, headers = {}) {
  const text = JSON.stringify(body)
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-project': '1', ...headers },
    async *[Symbol.asyncIterator]() { yield Buffer.from(text) },
  }
}

function response() {
  return {
    status: 0,
    payload: undefined,
    writeHead(status) { this.status = status },
    end(text) { this.payload = JSON.parse(text) },
  }
}

const MODEL_OUTPUT = [
  '好的，结果如下：',
  '```json',
  JSON.stringify({
    goal: '把 mark2 的海外营销跑起来',
    state: '落地页改版中',
    doing: ['落地页配图', '定价页文案'],
    todo: ['投放素材', '埋点'],
    decisions: [{ text: '渠道只做 A', why: 'B 的转化太差' }, '保留邮件列表'],
    rules: ['不碰生产环境'],
    next: '等素材，先写定价页',
    updatedAt: '2000-01-01T00:00:00.000Z',
  }),
  '```',
].join('\n')

async function bench({ modelOutput = MODEL_OUTPUT, target, messages: inputMessages, compaction, script } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-project-'))
  const session = {
    id: SESSION_ID,
    header: { id: SESSION_ID, cwd },
    deriveMessages: () => (inputMessages ?? [
      { role: 'user', content: [{ type: 'text', text: '目标是把 mark2 的海外营销跑起来' }] },
      { role: 'assistant', content: [{ type: 'tool-call', id: 't1' }, { type: 'text', text: '先改落地页' }] },
      { role: 'user', content: [{ type: 'text', text: '渠道 B 否掉，只做 A' }] },
    ]),
    requestHeader: () => ({ config: target }),
  }
  const agent = { session, options: target ?? {} }
  const prompts = []
  const sections = []
  const routes = []
  // tidy 建出来的新会话在 Host 上是活的：给它们一个只会记 append 的桩，
  // 用来核对「整理完进入对话界面」补的那对空回合。
  const freshSessions = new Map()
  const appended = []
  // 新会话在 Host 上的回合投影：默认空会话（lastTurn 0、没有未闭合回合）。
  let boundary = { openTurnStartSeq: null, lastTurn: 0 }
  function freshSession(id) {
    if (!freshSessions.has(id)) {
      freshSessions.set(id, {
        id,
        header: { id, cwd },
        append(events) { appended.push({ sessionId: id, events }); return [] },
      })
    }
    return freshSessions.get(id)
  }
  // 假工作区注册表：create 按路径去重，get 让「工作区里还有没有会话」可判，delete 记下调用。
  const workspaces = []
  const workspaceRegistry = {
    list: () => workspaces,
    get: (id) => workspaces.find(workspace => workspace.id === id),
    async create(path, title) {
      const existing = workspaces.find(workspace => workspace.path === path)
      if (existing !== undefined) return existing
      const workspace = {
        id: 'ws-' + (workspaces.length + 1),
        path,
        title,
        sessionIds: [],
        setTitle(next) { this.title = next },
      }
      workspaces.push(workspace)
      return workspace
    },
    async delete(id) {
      const index = workspaces.findIndex(workspace => workspace.id === id)
      if (index < 0) return false
      workspaces.splice(index, 1)
      return true
    },
  }
  const values = {
    sessions: { get: (id) => (id === SESSION_ID ? session : freshSession(id)) },
    agents: { get: (id) => (id === SESSION_ID ? agent : undefined), turnBoundaryOf: () => boundary },
    workspaceRegistry,
    webServer: { register: (route) => { routes.push(route); return () => {} } },
    compaction,
    llm: {
      async *stream(options) {
        prompts.push(options)
        const step = script === undefined ? undefined : script.shift()
        if (step !== undefined && step.kind === 'max-tokens') {
          if (typeof step.text === 'string') yield { type: 'text-delta', index: 0, text: step.text }
          yield { type: 'finish', reason: { kind: 'max-tokens' } }
          return
        }
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: modelOutput }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const ctx = {
    get: (name) => values[name],
    effect: (setup) => { const dispose = setup(); return () => { if (typeof dispose === 'function') dispose() } },
    inject: (deps, callback) => callback({
      systemPrompt: { section: (definition) => { sections.push(definition) } },
      get: (name) => values[name],
    }),
    logger: { warn() {}, error() {} },
  }
  installStatus(ctx, {
    statusDir: '.dsh/status',
    todoDir: join(cwd, '.todos'),
    maxSourceChars: 8000,
    maxTokens: 512,
  })
  assert.equal(routes.length, 10, 'plan/commit/read 加 todo 七条路由')
  assert.equal(sections.length, 1, '一个系统提示词节')
  async function call(path, body, headers) {
    const route = routes.find(entry => entry.path === path)
    assert.notEqual(route, undefined, `缺少路由 ${path}`)
    const res = response()
    route.handler(request(body, headers), res)
    for (let tick = 0; tick < 400 && res.payload === undefined; tick++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    assert.notEqual(res.payload, undefined, `路由 ${path} 应在超时前写完响应`)
    return res
  }
  // setBoundary 让「会话已有回合」的用例改 Host 侧的回合投影。
  return { cwd, session, prompts, sections, workspaces, appended, call, setBoundary: (next) => { boundary = next }, cleanup: () => rm(cwd, { recursive: true, force: true }) }
}

async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

// 1. plan：模型输出带围栏和废话也能解析，项目名回退到目录名，时间戳由服务端覆盖。
{
  const b = await bench({ target: { provider: 'p', model: 'm' } })
  const res = await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID })
  assert.equal(res.status, 200, JSON.stringify(res.payload))
  assert.equal(res.payload.status.goal, '把 mark2 的海外营销跑起来')
  assert.deepEqual(res.payload.status.doing, ['落地页配图', '定价页文案'])
  assert.deepEqual(res.payload.status.decisions[0], { text: '渠道只做 A', why: 'B 的转化太差' })
  assert.deepEqual(res.payload.status.decisions[1], { text: '保留邮件列表', why: '' })
  assert.equal(res.payload.status.updatedAt.startsWith('2000-01-01'), false)
  assert.equal(res.payload.status.summary, '落地页改版中；下一步：等素材，先写定价页', '模型漏掉摘要时用当前进展兜底')
  assert.equal(b.prompts.length, 1)
  assert.equal(b.prompts[0].provider, 'p')
  assert.match(b.prompts[0].messages[0].content[0].text, /用户: 渠道 B 否掉/)
  assert.equal(await exists(join(b.cwd, '.dsh/status', SESSION_ID + '.json')), false, 'plan 不落盘')
  await b.cleanup()
}

// 2. commit 落盘，read 读回，提示词节跟着出现。
{
  const b = await bench({ target: { provider: 'p', model: 'm' } })
  const status = {
    project: 'mark2',
    goal: '把海外营销跑起来',
    state: '落地页改版中',
    doing: ['落地页配图'],
    todo: ['投放素材'],
    decisions: [{ text: '只做 A', why: '' }],
    rules: ['不碰生产环境'],
    next: '写定价页',
  }
  const committed = await b.call('/plugins/dsh-project/status/commit', { sessionId: SESSION_ID, newSessionId: 'session-tidy-next', status })
  assert.equal(committed.status, 200, JSON.stringify(committed.payload))
  // 整理完的新会话不能再是空白草稿：补一对空回合，输入框才落到对话界面底部。
  // 回合号必须是 0：新会话的 agent 建好时就冻结了下一个回合号 1，写 1 会撞号。
  const continued = b.appended.find(entry => entry.sessionId === 'session-tidy-next')
  assert.notEqual(continued, undefined, 'commit 要给新会话补上回合边界')
  assert.deepEqual(continued.events.map(event => event[0]), ['turn/start', 'turn/end'])
  assert.deepEqual(continued.events[0][1], { turn: 0 })
  assert.deepEqual(continued.events[1][1], { turn: 0, reason: { kind: 'completed' } })
  const saved = JSON.parse(await readFile(join(b.cwd, '.dsh/status', SESSION_ID + '.json'), 'utf8'))
  assert.equal(saved.project, 'mark2')
  assert.equal(saved.summary, '落地页改版中；下一步：写定价页', 'commit 也要补上漏掉的摘要')
  assert.equal(saved.rules[0], '不碰生产环境')

  const read = await b.call('/plugins/dsh-project/status/read', { sessionId: SESSION_ID })
  assert.equal(read.status, 200)
  assert.equal(read.payload.status.goal, '把海外营销跑起来')

  const rendered = b.sections[0].text({ agent: { session: b.session } })
  assert.match(rendered, /## 项目状态/)
  // 接续摘要已经不写进会话，模型只能从状态节里拿到它。
  assert.match(rendered, /上一轮：落地页改版中；下一步：写定价页/)
  assert.match(rendered, /整体目标：把海外营销跑起来/)
  assert.match(rendered, /当前状态：落地页改版中/)
  assert.match(rendered, /决策：只做 A/)
  await b.cleanup()
}

// 2a. 已经有回合、或者回合没闭合的会话不补空回合：它本来就不是草稿，
// 插一个回合 0 只会把后面的编号和折叠状态搅乱。
{
  for (const boundary of [{ openTurnStartSeq: null, lastTurn: 2 }, { openTurnStartSeq: 7, lastTurn: 2 }]) {
    const b = await bench({ target: { provider: 'p', model: 'm' } })
    b.setBoundary(boundary)
    const committed = await b.call('/plugins/dsh-project/status/commit', {
      sessionId: SESSION_ID,
      newSessionId: 'session-tidy-next',
      status: { project: 'mark2', summary: '接着做', goal: '把事做完', state: '进行中' },
    })
    assert.equal(committed.status, 200, JSON.stringify(committed.payload))
    assert.equal(
      b.appended.some(entry => entry.sessionId === 'session-tidy-next'),
      false,
      '已有回合的会话不该再补空回合：' + JSON.stringify(boundary),
    )
    await b.cleanup()
  }
}

// 2b. commit 带 newSessionId：新会话拿到同一份状态，别的会话读不到。
{
  const b = await bench({ target: { provider: 'p', model: 'm' } })
  const status = {
    project: 'mark2', goal: '把海外营销跑起来', state: '落地页改版中',
    doing: [], todo: [], decisions: [], rules: [], next: '写定价页',
  }
  const res = await b.call('/plugins/dsh-project/status/commit', {
    sessionId: SESSION_ID, newSessionId: 'session-tidy-next', status,
  })
  assert.equal(res.status, 200, JSON.stringify(res.payload))
  assert.equal(await exists(join(b.cwd, '.dsh/status', 'session-tidy-next.json')), true)
  assert.equal(await exists(join(b.cwd, '.dsh/status', 'seed.json')), false, '不再写种子')
  const copy = JSON.parse(await readFile(join(b.cwd, '.dsh/status', 'session-tidy-next.json'), 'utf8'))
  assert.equal(copy.goal, '把海外营销跑起来')
  await b.cleanup()
}

// 2c. 不带 newSessionId 的 commit 被拒绝：没有继承就不写。
{
  const b = await bench({ target: { provider: 'p', model: 'm' } })
  const res = await b.call('/plugins/dsh-project/status/commit', {
    sessionId: SESSION_ID,
    status: { project: 'x', goal: 'g', state: 's', doing: [], todo: [], decisions: [], rules: [], next: 'n' },
  })
  assert.equal(res.status, 400, JSON.stringify(res.payload))
  assert.equal(res.payload.code, 'tidy/invalid-session')
  assert.equal(await exists(join(b.cwd, '.dsh/status', SESSION_ID + '.json')), false)
  await b.cleanup()
}

// 3. 没写过状态时，提示词节返回空串。
{
  const b = await bench({ target: { provider: 'p', model: 'm' } })
  assert.equal(b.sections[0].text({ agent: { session: b.session } }), '')
  await b.cleanup()
}

// 4. 非法 id、跨站请求、缺模型路由都按约定拒绝。
{
  const b = await bench({ target: undefined })
  assert.equal((await b.call('/plugins/dsh-project/status/plan', { sessionId: '../etc' })).status, 400)
  assert.equal((await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID }, { 'sec-fetch-site': 'cross-site' })).status, 403)
  const noModel = await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID })
  assert.equal(noModel.status, 409)
  assert.equal(noModel.payload.code, 'tidy/no-model')
  await b.cleanup()
}

// 4b. todo：建、列、plan 认 todo、commit 换会话、提示词带范围、关闭。
{
  const b = await bench({ target: { provider: 'p', model: 'm' } })
  const prepared = await b.call('/plugins/dsh-project/todos/prepare', {})
  assert.equal(prepared.status, 200, JSON.stringify(prepared.payload))
  const todoId = prepared.payload.id
  assert.match(todoId, /^todo-/)
  assert.equal(await exists(prepared.payload.cwd), true)
  // prepare 只保证目录和工作区，不落记录：临时会话靠这一步拿工作区，不能顺手建出一条待办。
  assert.equal((await b.call('/plugins/dsh-project/todos/list', {})).payload.todos.length, 0)

  const scope = [join(b.cwd, 'plugin'), join(b.cwd, 'README.md')]
  const created = await b.call('/plugins/dsh-project/todos/create', {
    id: todoId, title: '加 todo 模式', sessionId: SESSION_ID, scope,
  })
  assert.equal(created.status, 200, JSON.stringify(created.payload))
  assert.equal(created.payload.todo.title, '加 todo 模式')
  assert.deepEqual(created.payload.todo.scope, scope)

  const list = await b.call('/plugins/dsh-project/todos/list', {})
  assert.equal(list.payload.todos.length, 1)

  const plan = await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID })
  assert.equal(plan.status, 200, JSON.stringify(plan.payload))
  assert.equal(plan.payload.todoId, todoId)
  assert.equal(plan.payload.title, '加 todo 模式')
  assert.deepEqual(plan.payload.status.scope, scope, '模型没给 scope 时沿用旧范围')

  const planPrompt = b.prompts[0].messages[0].content[0].text
  assert.match(planPrompt, /加 todo 模式/)
  assert.match(planPrompt, /上一版状态/)
  // 上一版必须带 summary 这个键：删掉它，模型会照着旧键输出，待办每次都漏摘要。
  assert.match(planPrompt, /"summary": ""/)
  assert.equal(plan.payload.status.summary, '落地页改版中；下一步：等素材，先写定价页')

  const committed = await b.call('/plugins/dsh-project/status/commit', {
    sessionId: SESSION_ID,
    newSessionId: 'session-todo-next',
    todoId,
    status: { goal: '把 todo 模式做出来', state: '写 host', scope: [join(b.cwd, 'src')] },
  })
  assert.equal(committed.status, 200, JSON.stringify(committed.payload))
  assert.equal(committed.payload.status.sessionId, 'session-todo-next')
  assert.deepEqual(committed.payload.status.scope, [join(b.cwd, 'src')])

  const rendered = b.sections[0].text({ agent: { session: { id: 'session-todo-next' } } })
  assert.match(rendered, /## 待办状态/)
  assert.match(rendered, /待办：加 todo 模式/)
  assert.match(rendered, /上一轮：写 host/)
  assert.match(rendered, /工作范围：/)
  assert.match(rendered, /范围之外的文件不要碰/)

  const closed = await b.call('/plugins/dsh-project/todos/close', { todoId })
  assert.equal(closed.status, 200, JSON.stringify(closed.payload))
  assert.equal(closed.payload.todo.status, 'done')
  assert.notEqual(closed.payload.todo.closedAt, '')

  await b.cleanup()
}

// 4c. 待办的 commit 不依赖旧会话还活着：预览期间会话被回收也能写。
{
  const b = await bench({ target: { provider: 'p', model: 'm' } })
  const prepared = await b.call('/plugins/dsh-project/todos/prepare', {})
  const todoId = prepared.payload.id
  await b.call('/plugins/dsh-project/todos/create', {
    id: todoId, title: '冷会话', sessionId: 'session-cold', scope: [],
  })
  const committed = await b.call('/plugins/dsh-project/status/commit', {
    sessionId: 'session-cold',
    newSessionId: 'session-cold-next',
    todoId,
    status: { goal: 'g', state: 's' },
  })
  assert.equal(committed.status, 200, JSON.stringify(committed.payload))
  assert.equal(committed.payload.status.sessionId, 'session-cold-next')
  await b.cleanup()
}

// 4d. 临时会话占着共用工作区时，删待办 / 失败收尾不能把工作区拆掉。
{
  const b = await bench({ target: { provider: 'p', model: 'm' } })
  const prepared = await b.call('/plugins/dsh-project/todos/prepare', {})
  assert.equal(prepared.status, 200, JSON.stringify(prepared.payload))
  const shared = b.workspaces.find(workspace => workspace.id === prepared.payload.workspaceId)
  assert.notEqual(shared, undefined, 'prepare 要注册共用工作区')
  // 没有待办记录，但开着一台临时会话。
  shared.sessionIds.push('session-scratch')
  const kept = await b.call('/plugins/dsh-project/todos/delete', { todoId: 'todo-missing' })
  assert.equal(kept.status, 200, JSON.stringify(kept.payload))
  assert.ok(b.workspaces.some(workspace => workspace.id === shared.id), '工作区里还有会话时不拆')
  // 会话没了才收掉，侧栏不留空组。
  shared.sessionIds.length = 0
  const dropped = await b.call('/plugins/dsh-project/todos/delete', { todoId: 'todo-missing' })
  assert.equal(dropped.status, 200, JSON.stringify(dropped.payload))
  assert.equal(b.workspaces.some(workspace => workspace.id === shared.id), false, '没有会话时才拆')
  await b.cleanup()
}

// 5. 纯函数：JSON 提取、会话压缩截断、状态清洗。
{
  assert.deepEqual(parseStatusText('x {"a":1} y'), { a: 1 })
  assert.throws(() => parseStatusText('no json'))
  const long = 'a'.repeat(100) + '中'.repeat(100) + 'z'.repeat(100)
  const session = { deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: long }] }] }
  const clipped = transcriptOf(session, 120)
  assert.ok(clipped.length < long.length)
  assert.match(clipped, /中略/)
  assert.deepEqual(normalizeStatus({ doing: ['a', '', 3], todo: 'x' }).doing, ['a'])
  // 范围只留目录：文件并到父目录，目录原样保留。
  const scopeDir = await mkdtemp(join(tmpdir(), 'dsh-scope-'))
  const scopeFile = join(scopeDir, 'note.md')
  await writeFile(scopeFile, 'x')
  assert.deepEqual(normalizeScope([scopeFile, scopeDir, scopeFile]), [scopeDir])
  await rm(scopeDir, { recursive: true, force: true })
  assert.throws(() => normalizeStatus([]))
}

// 6. 先 compact 再抽状态：状态从压缩摘要上抽，流水账原文不进提示词。
{
  let compacted = 0
  const long = '这段是逐句流水账。'.repeat(1500)
  const messages = [{ role: 'user', content: [{ type: 'text', text: long }] }]
  const b = await bench({
    target: { provider: 'p', model: 'm' },
    messages,
    compaction: {
      async compactNow() {
        compacted += 1
        messages.splice(0, messages.length, {
          role: 'user',
          source: { kind: 'compact-checkpoint' },
          content: [{ type: 'text', text: '早期对话摘要：只留结论，流水账不保留。' }],
        })
      },
    },
  })
  const res = await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID })
  assert.equal(res.status, 200, JSON.stringify(res.payload))
  assert.equal(compacted, 1, '长会话应该触发一次 compact')
  assert.equal(res.payload.compacted, '', '压缩成功时不带跳过原因')
  const prompt = b.prompts[0].messages[0].content[0].text
  assert.match(prompt, /更早对话的摘要: 早期对话摘要/)
  assert.doesNotMatch(prompt, /逐句流水账/, '压缩后的原文不该再进提示词')
  await b.cleanup()
}

// 7. 固定先压：短会话也走 compact；没东西可压（null）就照常抽。
{
  let compacted = 0
  const b = await bench({
    target: { provider: 'p', model: 'm' },
    compaction: { async compactNow() { compacted += 1; return null } },
  })
  const res = await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID })
  assert.equal(res.status, 200, JSON.stringify(res.payload))
  assert.equal(compacted, 1, '每次整理都先调 compact')
  assert.equal(res.payload.compacted, 'nothing', '没东西可压时把原因带回来')
  await b.cleanup()
}

// 8. 输出被 maxTokens 截断：先加预算重试，成功就正常返回。
{
  const b = await bench({
    target: { provider: 'p', model: 'm' },
    script: [{ kind: 'max-tokens', text: '{"goal":' }],
  })
  const res = await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID })
  assert.equal(res.status, 200, JSON.stringify(res.payload))
  assert.equal(b.prompts.length, 2, '截断后重试一次')
  assert.equal(b.prompts[1].maxTokens >= 32768, true, '重试放大输出预算')
  assert.equal(res.payload.degraded, null)
  assert.equal(res.payload.status.summary, '落地页改版中；下一步：等素材，先写定价页')
  await b.cleanup()
}

// 9. 两次都截断：有上一版就沿用，并告诉客户端 degraded。
{
  const b = await bench({
    target: { provider: 'p', model: 'm' },
    script: [{ kind: 'max-tokens' }, { kind: 'max-tokens' }],
  })
  await mkdir(join(b.cwd, '.dsh/status'), { recursive: true })
  await writeFile(join(b.cwd, '.dsh/status', SESSION_ID + '.json'), JSON.stringify({
    project: 'mark2', goal: '旧目标', state: '旧进展', next: '旧下一步',
  }))
  const res = await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID })
  assert.equal(res.status, 200, JSON.stringify(res.payload))
  assert.equal(res.payload.degraded, 'truncated')
  assert.equal(res.payload.status.goal, '旧目标')
  assert.equal(res.payload.status.summary, '旧进展；下一步：旧下一步')
  await b.cleanup()
}

// 9b. 整件事的 goal/state 当底稿进提示词，轮次的 summary/next 清空：goal 不许退化成上一轮总结。
{
  const b = await bench({ target: { provider: 'p', model: 'm' } })
  await mkdir(join(b.cwd, '.dsh/status'), { recursive: true })
  await writeFile(join(b.cwd, '.dsh/status', SESSION_ID + '.json'), JSON.stringify({
    project: 'mark2', goal: '旧目标', state: '旧进展', summary: '旧摘要', next: '旧下一步', todo: ['旧待办'],
  }))
  const res = await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID })
  assert.equal(res.status, 200, JSON.stringify(res.payload))
  const prompt = b.prompts[0].messages[0].content[0].text
  assert.match(prompt, /整件事的底稿/, '提示词要说清上一版是整件事的底稿')
  assert.match(prompt, /"summary": ""/, '上一版的 summary 是轮次字段，要清空')
  assert.match(prompt, /"next": ""/, '上一版的 next 是轮次字段，要清空')
  assert.doesNotMatch(prompt, /旧摘要/, '旧 summary 不能当底稿喂回去')
  assert.doesNotMatch(prompt, /旧下一步/, '旧 next 不能当底稿喂回去')
  assert.match(prompt, /旧目标/, '旧 goal 是整件事的目标，留在底稿里')
  assert.match(prompt, /旧进展/, '旧 state 是整件事的现状，留在底稿里')
  assert.match(prompt, /旧待办/, 'todo 仍作为参考保留')
  assert.equal(res.payload.status.goal, '把 mark2 的海外营销跑起来', '本轮输出覆盖旧 goal')
  await b.cleanup()
}

// 10. 没有上一版又不给状态：给一段原文草稿，不弹错误。
{
  const b = await bench({
    target: { provider: 'p', model: 'm' },
    script: [{ kind: 'max-tokens' }, { kind: 'max-tokens' }],
  })
  const res = await b.call('/plugins/dsh-project/status/plan', { sessionId: SESSION_ID })
  assert.equal(res.status, 200, JSON.stringify(res.payload))
  assert.equal(res.payload.degraded, 'fallback')
  assert.notEqual(res.payload.status.summary, '')
  await b.cleanup()
}

console.log('dsh-project host: all checks passed')