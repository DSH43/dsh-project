#!/usr/bin/env node
// 把 ui-workspace-sidebar-header.patch 打进一份 dsh 源码 checkout，重复跑不会叠加。
//
// 用法：
//   node patch/apply.mjs                       默认找 /Users/leeo/Code/deepseek-harness
//   node patch/apply.mjs /path/to/dsh-checkout
//   DSH_REPO=/path/to/dsh-checkout node patch/apply.mjs
//
// 退出码：0 已应用（这次打的或本来就在），1 打不上（打印手工处理办法），2 用法/环境不对。
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const patchFile = join(here, 'ui-workspace-sidebar-header.patch')

/** 补丁改到的三个文件，按依赖顺序。 */
const FILES = [
  'packages/client/ui-workspace/src/client/contract/slots.ts',
  'packages/client/ui-workspace/src/client/index.ts',
  'packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.tsx',
]

/** 打过补丁才会出现的字符串，用来判重。 */
const MARKER = 'sidebar.workspaces.header.label'

const target = resolve(process.argv[2] ?? process.env.DSH_REPO ?? '/Users/leeo/Code/deepseek-harness')

if (! existsSync(patchFile)) {
  console.error(`[dsh-project] 找不到补丁文件：${patchFile}`)
  process.exit(2)
}
if (! existsSync(join(target, 'packages/client/ui-workspace'))) {
  console.error(`[dsh-project] ${target} 看着不像 dsh 源码仓库（没有 packages/client/ui-workspace）`)
  process.exit(2)
}

const slotsFile = join(target, FILES[0])
const applied = existsSync(slotsFile) && readFileSync(slotsFile, 'utf8').includes(MARKER)
if (applied) {
  console.log(`[dsh-project] 补丁已经在 ${target} 里了，不用再打。`)
  process.exit(0)
}

const git = (...args) => execFileSync('git', args, { cwd: target, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** 先试三方合并（上游漂移时靠它吃掉上下文差异），不行再试老实应用。 */
const attempts = [
  { label: 'git apply --3way', args: ['apply', '--3way', '--whitespace=nowarn', patchFile] },
  { label: 'git apply', args: ['apply', '--whitespace=nowarn', patchFile] },
]

const errors = []
for (const attempt of attempts) {
  try {
    git(...attempt.args)
    // --3way 把结果写进 index；退回来，让补丁以普通的未暂存改动留在工作区，状态看得懂。
    if (attempt.args.includes('--3way')) git('reset', '-q', '--', ...FILES)
    console.log(`[dsh-project] 补丁打进 ${target}（${attempt.label}）。`)
    console.log('[dsh-project] 接着要重新构建，否则跑的还是旧代码：')
    console.log(`  cd ${target} && pnpm install --frozen-lockfile && pnpm run build`)
    process.exit(0)
  } catch (error) {
    errors.push(`${attempt.label}:\n${String(error.stderr ?? error.message).trim()}`)
  }
}

console.error(`[dsh-project] 补丁打不上 ${target}。上游这几个文件变过，需要手工对一遍。`)
console.error('')
console.error(`  1. cd ${target}`)
console.error('  2. git apply --3way --reject patch/ui-workspace-sidebar-header.patch')
console.error('     会留下 .rej 文件，逐块手工合进目标文件；补丁很小，三个文件加起来 40 多行。')
console.error('  3. 合完删掉 .rej，再 pnpm run build')
console.error('')
console.error('常见漂移：WorkspaceBrowser.tsx 里标题那段 JSX 被重排、`sidebar.workspaces` 的')
console.error('children 表里插了别的槽、`SessionRowTrailingOwnerProps` 一带被挪位置。')
console.error('')
console.error(errors.join('\n\n'))
process.exit(1)