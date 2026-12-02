/**
 * 项目的纯逻辑：结构定义、模板、解析、完整性判断、提示词渲染、
 * 文件读写和冲突检测。这里不碰 dsh 的 Context，方便单测；host.js 只负责
 * 把 dsh 的服务接进来。
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'

/** 默认上下文文件，相对工作区根目录。 */
export const DEFAULT_FILE = '.dsh/context.md'

/** 默认注入上限（字符）。 */
export const DEFAULT_MAX_CHARS = 12000

/** 单次保存上限（字节），防止误贴大文件。 */
export const MAX_CONTENT_BYTES = 1024 * 1024

/**
 * 上下文的固定结构。三节各自回答一个问题，顺序就是模型读到的顺序。
 * 标题只是约定，用户可以在 Markdown 里自己加内容；解析器按标题匹配，
 * 不做字段级重排。
 */
export const SECTIONS = [
  {
    key: 'goal',
    title: '定位与目标',
    aliases: ['定位与目标', '定位和目标', '目标', '愿景', 'purpose', 'goal', 'goals', 'objective'],
    hint: '这个工作区是什么、为谁解决什么问题；最终要交付什么结果，什么状态算完成。',
  },
  {
    key: 'context',
    title: '背景与现状',
    aliases: ['背景与现状', '背景', '现状', '背景资料', 'context', 'background', 'current state'],
    hint: '为什么做；已经有什么（代码、数据、外部条件）；现在卡在哪；哪些事实不能想当然。',
  },
  {
    key: 'boundary',
    title: '边界与原则',
    aliases: ['边界与原则', '边界', '原则', '约束', '范围', 'boundaries', 'constraints', 'principles', 'scope'],
    hint: '必须遵守的规则；明确不做的范围；遇到取舍时按什么原则决定。',
  },
]

/**
 * 新工作区的起始模板。每行都是待填的标签，没有注释和说明文字，
 * 保存后直接进提示词，不浪费 token。
 */
export const TEMPLATE = `# 项目上下文

## 定位与目标
- 这个工作区是什么、要交付什么、什么算完成：

## 背景与现状
- 为什么做、现在有什么、卡在哪：

## 边界与原则
- 必须遵守什么、明确不做什么：
`

/** 内容版本：用内容哈希判定冲突，不依赖 mtime 精度。 */
export function versionOf(content) {
  return createHash('sha1').update(content, 'utf8').digest('hex')
}

/**
 * 规范化标题，用于宽松匹配：去掉序号、标点、空白和大小写差异。
 * @param {string} value - 原始标题。
 * @returns {string} 可比较的键。
 */
export function normalizeHeading(value) {
  return String(value)
    .replace(/^\s*#{1,6}\s*/, '')
    .replace(/^\s*(?:\d+\s*[.、)]|[一二三四五六七八九十]+\s*[、.)])\s*/, '')
    .replace(/[：:（）()【】[\]「」『』“”"'`*_~!！?？,，.。;；/\\|-]+/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

const ALIAS_INDEX = new Map()
for (const section of SECTIONS) {
  for (const alias of [section.title, ...section.aliases]) ALIAS_INDEX.set(normalizeHeading(alias), section.key)
}

/**
 * 把一节正文里的纯标签行（例如「- 这是什么：」）去掉，判断是否真有内容。
 * @param {string} body - 节正文。
 * @returns {boolean} 是否有可读内容。
 */
export function hasMeaningfulText(body) {
  const lines = String(body ?? '').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.length === 0) continue
    if (/^<!--[\s\S]*-->$/.test(trimmed)) continue
    // "- 标签：" / "* 标签:" 这类只有冒号没有内容的行算未填。
    if (/^[-*+>\s]*[^：:]{0,60}[：:]\s*$/.test(trimmed)) continue
    const bare = trimmed
      .replace(/^[-*+>\s]*/, '')
      .replace(/^[（(【[「『]+/, '')
      .replace(/[）)】\]」』]+$/, '')
      .trim()
    if (/^(?:待填|待补充|TODO|TBD)\.?$/i.test(bare)) continue
    return true
  }
  return false
}

/**
 * 判断整篇内容是否真的能注入：跳过标题、注释、空标签行和 TODO。
 * 自由格式的一段话算有效内容；只有模板标签不算。
 * @param {string} text - 上下文原文。
 * @returns {boolean} 是否有会被模型看到的有效文本。
 */
export function hasInjectableText(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    if (/^#{1,6}\s/.test(trimmed)) continue
    if (/^<!--[\s\S]*-->$/.test(trimmed)) continue
    if (/^[-*+>\s]*[^：:]{0,60}[：:]\s*$/.test(trimmed)) continue
    const bare = trimmed
      .replace(/^[-*+>\s]*/, '')
      .replace(/^[（(【[「『]+/, '')
      .replace(/[）)】\]」』]+$/, '')
      .trim()
    if (/^(?:待填|待补充|TODO|TBD)\.?$/i.test(bare)) continue
    return true
  }
  return false
}

/**
 * 解析上下文的 Markdown 结构。只读取标题和节正文，不重写用户内容。
 * @param {string} content - 上下文原文。
 * @returns {{title: string, preamble: string, sections: Array<{key: string, title: string, body: string, known: boolean, filled: boolean}>, extras: Array<{title: string, body: string}>, filledCount: number}}
 */
export function parseContext(content) {
  const text = String(content ?? '')
  const lines = text.split(/\r?\n/)
  /** @type {Array<{title: string, body: string[], known: boolean, key: string}>} */
  const raw = []
  let title = ''
  let preamble = []
  let current = null
  let inFence = false

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    const heading = !inFence ? /^##\s+(.+?)\s*$/.exec(line) : null
    if (heading !== null) {
      current = { title: heading[1], body: [], known: true, key: ALIAS_INDEX.get(normalizeHeading(heading[1])) ?? '' }
      if (current.key === '') current.known = false
      raw.push(current)
      continue
    }
    const h1 = !inFence ? /^#\s+(.+?)\s*$/.exec(line) : null
    if (h1 !== null && current === null) {
      title = h1[1]
      continue
    }
    if (current === null) preamble.push(line)
    else current.body.push(line)
  }

  const sections = []
  const extras = []
  for (const item of raw) {
    const body = item.body.join('\n').replace(/^\s+|\s+$/g, '')
    if (item.known && !sections.some(existing => existing.key === item.key)) {
      sections.push({ key: item.key, title: item.title, body, known: true, filled: hasMeaningfulText(body) })
    } else {
      extras.push({ title: item.title, body })
    }
  }

  return {
    title: title.trim(),
    preamble: preamble.join('\n').trim(),
    sections,
    extras,
    filledCount: sections.filter(section => section.filled).length,
  }
}

/** 供界面展示的节元数据，按固定顺序。aliases 让界面和解析器认同一组标题。 */
export function sectionGuide() {
  return SECTIONS.map(({ key, title, hint, aliases }) => ({ key, title, hint, aliases: [title, ...aliases] }))
}

/**
 * 相对路径校验：只允许工作区内、不含 `..` 的普通相对路径。
 * @param {string} root - 工作区根目录。
 * @param {string} relative - 配置里的相对路径。
 * @returns {string} 绝对路径。
 */
export function contextPathFor(root, relative = DEFAULT_FILE) {
  const rel = String(relative ?? '').trim()
  if (rel === '' || isAbsolute(rel)) throw new Error('workspace context path must be a non-empty relative path')
  const parts = normalize(rel).split(/[\\/]+/)
  if (parts.includes('..')) throw new Error('workspace context path must not contain ".."')
  const abs = join(root, ...parts)
  if (abs !== root && !abs.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new Error('workspace context path escapes the workspace')
  }
  return abs
}

/**
 * 选择会话所属的工作区。先按注册的工作区取最长前缀；没有注册记录时，
 * 向上找第一个已经存在上下文文件的祖先目录；再退回到会话目录本身。
 * @param {Array<{path: string, title?: string}>} workspaces - 已注册工作区。
 * @param {string} cwd - 会话当前目录。
 * @param {string} relative - 上下文相对路径。
 * @param {(path: string) => boolean} exists - 文件存在性探测。
 * @returns {{path: string, title: string, registered: boolean}}
 */
export function resolveWorkspaceRoot(workspaces, cwd, relative = DEFAULT_FILE, exists = existsSync) {
  const normalizedCwd = normalize(String(cwd ?? ''))
  if (normalizedCwd === '') throw new Error('working directory is empty')
  let best
  for (const workspace of workspaces ?? []) {
    const path = normalize(String(workspace?.path ?? ''))
    if (path === '') continue
    const inside = normalizedCwd === path || normalizedCwd.startsWith(path.endsWith(sep) ? path : path + sep)
    if (!inside) continue
    if (best === undefined || path.length > best.path.length) {
      best = { path, title: String(workspace.title ?? basename(path)), registered: true }
    }
  }
  if (best !== undefined) return best

  let cursor = normalizedCwd
  for (;;) {
    try {
      if (exists(join(cursor, relative))) return { path: cursor, title: basename(cursor), registered: false }
    } catch {
      // 探测失败按不存在处理，继续向上
    }
    const parent = dirname(cursor)
    if (parent === cursor) break
    cursor = parent
  }
  return { path: normalizedCwd, title: basename(normalizedCwd), registered: false }
}

/**
 * 读取上下文文件。
 * @param {string} absolutePath - 上下文绝对路径。
 * @returns {{exists: boolean, content: string, version: string, bytes: number, mtimeMs: number}}
 */
export function readContextFile(absolutePath) {
  try {
    const stat = statSync(absolutePath)
    if (!stat.isFile()) return emptyContext()
    const content = readFileSync(absolutePath, 'utf8')
    return { exists: true, content, version: versionOf(content), bytes: Buffer.byteLength(content, 'utf8'), mtimeMs: stat.mtimeMs }
  } catch {
    return emptyContext()
  }
}

function emptyContext() {
  return { exists: false, content: '', version: '', bytes: 0, mtimeMs: 0 }
}

/** 冲突错误：调用方拿到 code 后把当前内容回给界面。 */
export class ContextConflictError extends Error {
  constructor(current) {
    super('workspace context changed on disk')
    this.name = 'ContextConflictError'
    this.code = 'conflict'
    this.current = current
  }
}

/**
 * 写上下文：可选内容版本校验，原子替换，保留目录。
 * @param {string} absolutePath - 目标文件。
 * @param {string} content - 新内容。
 * @param {string|null|undefined} baseVersion - 客户端读到的版本；不传表示强制覆盖。
 * @returns {{exists: true, content: string, version: string, bytes: number, mtimeMs: number}}
 */
export function writeContextFile(absolutePath, content, baseVersion) {
  const text = String(content ?? '')
  if (Buffer.byteLength(text, 'utf8') > MAX_CONTENT_BYTES) {
    const error = new Error('workspace context is too large')
    error.code = 'too-large'
    throw error
  }
  const current = readContextFile(absolutePath)
  if (baseVersion !== undefined && baseVersion !== null) {
    if (current.exists && current.version !== baseVersion) throw new ContextConflictError(current)
    if (!current.exists && baseVersion !== '') throw new ContextConflictError(current)
  }
  mkdirSync(dirname(absolutePath), { recursive: true })
  const temporary = absolutePath + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2)
  try {
    writeFileSync(temporary, text, 'utf8')
    renameSync(temporary, absolutePath)
  } catch (error) {
    try {
      unlinkSync(temporary)
    } catch {
      // 临时文件可能根本没建出来
    }
    throw error
  }
  return readContextFile(absolutePath)
}

/** 判断文本主语言，用来选择注入规则的措辞。 */
function prefersChinese(text) {
  const cjk = (String(text).match(/[\u4e00-\u9fff]/g) ?? []).length
  const latin = (String(text).match(/[A-Za-z]/g) ?? []).length
  return cjk > 0 && cjk * 2 >= latin
}

const RULES_ZH = [
  '这是本工作区的中心上下文，作为理解这里所有问题的默认背景。',
  '用户当次的指令优先；如果它改动上下文里的目标、范围或验收标准，先用一句话说明影响，再执行。',
  '上下文里的限制要认真对待；不可逆或会破坏已有产物的动作先停下确认。',
  '上下文没写到的事实不要猜，先查证或直接问。',
  '上下文由用户维护：你可以建议修改，但不要自行改写目标。',
  '沟通方式、安全边界和执行规范以 AGENTS.md 为准；其余冲突按更具体的一条做，判断不了先问用户。',
].map((line, index) => `${index + 1}. ${line}`).join('\n')

const RULES_EN = [
  'Treat this as the central context for this workspace and the default background for every question here.',
  'The user\'s current instruction wins; if it changes the context\'s goal, scope, or acceptance, state the impact in one sentence, then act.',
  'Take the limits in the context seriously. Stop and confirm before irreversible or destructive actions.',
  'Do not invent facts the context does not cover; verify or ask first.',
  'The user maintains this context. You may suggest changes, but never rewrite the goal on your own.',
  'AGENTS.md governs communication, safety boundaries, and execution conventions; for other conflicts follow the more specific one, and ask the user when you cannot tell.',
].map((line, index) => `${index + 1}. ${line}`).join('\n')

/**
 * 截断到预算内，尽量落在换行处。
 * @param {string} text - 原文。
 * @param {number} limit - 字符上限。
 * @returns {{text: string, truncated: boolean}}
 */
export function truncateContext(text, limit) {
  const source = String(text ?? '')
  if (!Number.isFinite(limit) || limit <= 0 || source.length <= limit) return { text: source, truncated: false }
  const cut = source.slice(0, limit)
  const at = cut.lastIndexOf('\n')
  const body = at > limit * 0.6 ? cut.slice(0, at) : cut
  return { text: body, truncated: true }
}

/**
 * 生成真正注入系统提示词的文本。内容为空时返回空串，调用方据此跳过注册。
 * @param {object} input - 工作区、上下文内容、预算。
 * @returns {string} 提示词片段。
 */
export function renderContextPrompt(input) {
  const content = String(input?.content ?? '').trim()
  if (!hasInjectableText(content)) return ''
  const title = String(input?.workspaceTitle ?? '').trim() || '未命名工作区'
  const file = String(input?.file ?? DEFAULT_FILE).trim()
  const contextPath = String(input?.contextPath ?? '').trim() || file
  const limit = Number.isFinite(input?.maxChars) ? input.maxChars : DEFAULT_MAX_CHARS
  // 文件自带的 H1 和外层 heading 重复，渲染时去掉第一个 H1，正文原样保留。
  const bodyText = content.replace(/^\s*#\s+[^\n]*(?:\r?\n)+/, '')
  const truncated = truncateContext(bodyText, limit)
  const rules = prefersChinese(content) ? RULES_ZH : RULES_EN
  const heading = prefersChinese(content) ? `## 项目上下文：${title}` : `## Project context: ${title}`
  const label = prefersChinese(content) ? '使用方式：' : 'How to use this context:'
  const pathLine = prefersChinese(content) ? `上下文文件：${contextPath}` : `Context file: ${contextPath}`
  const truncationNote = truncated.truncated
    ? (prefersChinese(content)
        ? `\n\n（上下文超过 ${limit} 字，以上为截断后的内容。需要完整执行时，先读 ${file} 或请用户精简。）`
        : `\n\n(The context exceeds ${limit} characters; the text above is truncated. Read ${file} or ask the user to shorten it before acting on the omitted part.)`)
    : ''
  return [heading, pathLine, '', label, rules, '', '---', '', truncated.text + truncationNote].join('\n')
}
