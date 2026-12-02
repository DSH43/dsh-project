/**
 * 上下文纯逻辑的单测：结构解析、完整性、渲染、路径校验、读写冲突。
 * 运行：node test-context.mjs
 */

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_FILE,
  TEMPLATE,
  contextPathFor,
  hasMeaningfulText,
  normalizeHeading,
  parseContext,
  readContextFile,
  renderContextPrompt,
  resolveWorkspaceRoot,
  truncateContext,
  versionOf,
  writeContextFile,
} from './context.js'

const failures = []
function test(name, fn) {
  try {
    fn()
    console.log('ok   ' + name)
  } catch (error) {
    failures.push({ name, error })
    console.log('FAIL ' + name)
    console.log(error?.stack ?? String(error))
  }
}

test('normalizes numbered and punctuated headings', () => {
  assert.equal(normalizeHeading('## 1. 定位与目标'), '定位与目标')
  assert.equal(normalizeHeading('## 背景与现状：'), '背景与现状')
  assert.equal(normalizeHeading('### Current focus'), 'currentfocus')
})

test('template parses into three empty sections', () => {
  const parsed = parseContext(TEMPLATE)
  assert.equal(parsed.sections.length, 3)
  assert.equal(parsed.filledCount, 0)
  assert.deepEqual(parsed.sections.map(section => section.key), ['goal', 'context', 'boundary'])
  for (const section of parsed.sections) assert.equal(section.filled, false)
})

test('filled template reports every section', () => {
  const parsed = parseContext(TEMPLATE
    .replace('- 这个工作区是什么、要交付什么、什么算完成：', '- 这个工作区是什么、要交付什么、什么算完成：一个本地插件工作区')
    .replace('- 为什么做、现在有什么、卡在哪：', '- 为什么做、现在有什么、卡在哪：把工作区背景固定下来')
    .replace('- 必须遵守什么、明确不做什么：', '- 必须遵守什么、明确不做什么：不碰 qs-router 的真实凭证'))
  assert.equal(parsed.filledCount, 3)
})

test('accepts unnumbered headings and ignores fenced code', () => {
  const parsed = parseContext([
    '# 上下文',
    '',
    '## 目标',
    '- 做一个东西',
    '',
    '## 边界',
    '```md',
    '## 目标',
    '```',
    '- 不乱改',
  ].join('\n'))
  assert.equal(parsed.sections.length, 2)
  assert.equal(parsed.sections[0].filled, true)
  assert.equal(parsed.sections[1].filled, true)
})

test('label-only lines do not count as content', () => {
  assert.equal(hasMeaningfulText('- 这是什么：\n- 要交付的结果：'), false)
  assert.equal(hasMeaningfulText('- 这是什么：插件'), true)
  assert.equal(hasMeaningfulText('（待填）'), false)
  assert.equal(hasMeaningfulText('TODO'), false)
})

test('alias headings map to the canonical section keys', () => {
  const parsed = parseContext('## 目标\n- 做插件\n\n## 背景\n- 有历史\n\n## 边界\n- 不动凭证')
  assert.deepEqual(parsed.sections.map(section => section.key), ['goal', 'context', 'boundary'])
  assert.equal(parsed.filledCount, 3)
})

test('render includes title, rules, path and body', () => {
  const prompt = renderContextPrompt({
    workspaceTitle: 'workspace-ds',
    file: DEFAULT_FILE,
    content: '## 定位与目标\n- 这是个人工作区',
    maxChars: 1000,
  })
  assert.match(prompt, /## 项目上下文：workspace-ds/)
  assert.match(prompt, /\.dsh\/context\.md/)
  assert.match(prompt, /使用方式：/)
  assert.match(prompt, /这是个人工作区/)
})

test('render strips the document H1 to avoid a duplicate title', () => {
  const prompt = renderContextPrompt({
    workspaceTitle: 'demo',
    file: DEFAULT_FILE,
    content: '# My document title\n\n## 定位与目标\n- body',
  })
  assert.doesNotMatch(prompt, /My document title/)
  assert.match(prompt, /- body/)
})

test('render returns empty string for empty content', () => {
  assert.equal(renderContextPrompt({ content: '   ', workspaceTitle: 'x' }), '')
})

test('render switches rules to English for English content', () => {
  const prompt = renderContextPrompt({
    workspaceTitle: 'demo',
    file: DEFAULT_FILE,
    content: '## Goal\nShip the plugin.',
  })
  assert.match(prompt, /Project context: demo/)
  assert.match(prompt, /How to use this context:/)
})

test('truncates on a line boundary and notes the cut', () => {
  const content = Array.from({ length: 40 }, (_, index) => '- line ' + index + ' ' + 'x'.repeat(20)).join('\n')
  const prompt = renderContextPrompt({ workspaceTitle: 'demo', file: DEFAULT_FILE, content, maxChars: 200 })
  assert.ok(prompt.length < content.length + 400)
  assert.match(prompt, /truncated/)
  const { text, truncated } = truncateContext(content, 200)
  assert.equal(truncated, true)
  assert.ok(text.length <= 200)
})

test('context path rejects absolute and parent traversal', () => {
  assert.throws(() => contextPathFor('/tmp/ws', '/etc/passwd'))
  assert.throws(() => contextPathFor('/tmp/ws', '../outside.md'))
  assert.equal(contextPathFor('/tmp/ws', DEFAULT_FILE), '/tmp/ws/.dsh/context.md')
})

test('workspace resolution prefers the longest registered prefix', () => {
  const workspaces = [
    { path: '/work', title: 'Documents' },
    { path: '/work/workspace-ds', title: 'workspace-ds' },
  ]
  const root = resolveWorkspaceRoot(workspaces, '/work/workspace-ds/plugin', DEFAULT_FILE, () => false)
  assert.equal(root.path, '/work/workspace-ds')
  assert.equal(root.title, 'workspace-ds')
  assert.equal(root.registered, true)
})

test('workspace resolution falls back to the nearest ancestor with a context', () => {
  const root = resolveWorkspaceRoot([], '/tmp/a/b/c', DEFAULT_FILE, path => path === '/tmp/a/.dsh/context.md')
  assert.equal(root.path, '/tmp/a')
  assert.equal(root.registered, false)
})

test('read/write/conflict round trip', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-context-'))
  try {
    const path = join(dir, '.dsh', 'context.md')
    assert.equal(readContextFile(path).exists, false)
    const written = writeContextFile(path, '# 一\n内容', '')
    assert.equal(written.exists, true)
    assert.equal(readContextFile(path).content, '# 一\n内容')
    assert.equal(written.version, versionOf('# 一\n内容'))

    // 相同 baseVersion 可以覆盖
    const second = writeContextFile(path, '# 二\n新内容', written.version)
    assert.equal(second.content, '# 二\n新内容')

    // 过期 baseVersion 触发冲突，并带回磁盘内容
    assert.throws(
      () => writeContextFile(path, '# 三', written.version),
      error => error.code === 'conflict' && error.current.content === '# 二\n新内容',
    )
    assert.equal(readFileSync(path, 'utf8'), '# 二\n新内容')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('write creates missing directories', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-context-'))
  try {
    const path = join(dir, 'deep', 'nested', 'context.md')
    writeContextFile(path, 'hello', undefined)
    assert.equal(readFileSync(path, 'utf8'), 'hello')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('oversized content is rejected', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-context-'))
  try {
    const path = join(dir, 'context.md')
    assert.throws(() => writeContextFile(path, 'x'.repeat(1024 * 1024 + 1), undefined), error => error.code === 'too-large')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

if (failures.length > 0) {
  console.error('\n' + failures.length + ' test(s) failed')
  process.exit(1)
}
console.log('\nall context tests passed')
