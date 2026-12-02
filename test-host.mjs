/**
 * Host 半边的集成测试：用假 ctx 跑通提示词注册和 HTTP 路由。
 * 运行：node test-host.mjs
 */

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
let assembled = null

const systemPrompt = {
  section(config) {
    sections.set(config.name, config)
    return () => sections.delete(config.name)
  },
  async assemble(context) {
    const config = sections.get('workspace:context')
    assembled = config === undefined ? null : config.text(context)
    return { sections: config === undefined ? [] : [{ name: config.name, text: assembled }] }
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
    if (name === 'workspaceRegistry') {
      return { list: () => [{ path: workspace, title: '测试工作区' }] }
    }
    if (name === 'workingDirectory') return { get: () => workspace }
    if (name === 'sessions') return { get: id => (id === 'session-1' ? session : undefined) }
    if (name === 'agents') return { get: id => (id === 'session-1' ? { id, session } : undefined) }
    if (name === 'systemPrompt') return systemPrompt
    return undefined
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
    : Object.assign(Readable.from([Buffer.from(JSON.stringify(body), 'utf8')]), { method, url, headers })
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
  apply(ctx, { file: '.dsh/context.md', maxChars: 4000 })
  assert.ok(sections.has('workspace:context'))
  assert.equal(sections.get('workspace:context').order, 100)
  assert.ok(routes.has('/plugins/dsh-project/context'))
  assert.ok(routes.has('/plugins/dsh-project/preview'))
  assert.ok(routes.has('/plugins/dsh-project/open'))
  assert.ok(routes.has('/plugins/dsh-project/selftest'))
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
