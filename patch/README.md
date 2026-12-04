# dsh-project 源码补丁（可选）

给 `dsh-project` 的「标题即下拉」用的。装它，侧栏分区标题变成可点的下拉；不装，插件退回
侧栏底部的「待办」开关，其他功能都在。

## 为什么非要改源码

dsh 的侧栏分区标题在 `ui-workspace` 里是写死的一行文字，没留槽。插件能挂的座位
`sidebar.workspaces` 是 `single`，已经给 `WorkspaceBrowser` 占着；`ui-slots` 只对 `hoc`
类型的座位开外部包装层，这个座位不是。所以公开面里没有任何位置能插进标题那一行。

补丁补的就是这两个槽：

| 槽 | 类型 | owner props | 用途 |
| --- | --- | --- | --- |
| `sidebar.workspaces.header.label` | `single` | `{ wide, text }` | 占住就替掉「工作区 / 会话」那行文字；`text` 是原本要显示的字，占位者可以照抄 |
| `sidebar.workspaces.header.action` | `list` | `{ wide }` | 标题和搜索按钮之间，按 `order` 排的额外控件；折叠成图标条时只有它还在 |

## 影响面

三个文件，四十多行，没有插件占标题槽时行为不变：

- `packages/client/ui-workspace/src/client/contract/slots.ts`
  两个 owner props 接口、`SlotMap` 两条、`PropsRenderSlots` 联合里加两个键。
- `packages/client/ui-workspace/src/client/index.ts`
  `sidebar.workspaces` 条目的 children 表登记这两个槽。
- `packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.tsx`
  标题那行改走 `renderSlot`（带 fallback），搜索框之前在它后面渲染 action 槽。

原提交里还顺手改了两个测试（`apply.client.spec.ts`、`workspace-browser.client.spec.tsx`），
这里没带上：测试文件在上游改得最勤，带着它只会让补丁更难打。验证走本插件自己的
`test-client.mjs` 和手工看一眼。

## 装

```sh
node patch/apply.mjs                                  # 默认 /Users/leeo/Code/deepseek-harness
node patch/apply.mjs /path/to/dsh-checkout            # 或者指定
DSH_REPO=/path/to/dsh-checkout node patch/apply.mjs
```

脚本先试 `git apply --3way`，不行退回老实 `git apply`；已经打过就直接退出，不会叠加。

打完要重新构建，不然跑的还是旧 bundle：

```sh
cd /path/to/dsh-checkout && pnpm install --frozen-lockfile && pnpm run build
```

然后重启 `dsh web`（或者用 `start.sh --refresh`）。

## 不打补丁会怎样

插件照常加载。`client.js` 里那两个入口用 `ctx.slots.inject` 等槽出现，槽永远不出现，回调
就不会跑，也不报错；标题保持原样，底部「待办」开关接管。所以补丁是可选的，缺了只少一个
入口。

## 升级 dsh 之后要重放

`git checkout` 新 tag 会把补丁丢掉——它不在上游。升级完重新跑一次 `apply.mjs` 再 build。

补丁的行锚点挑的是上游很少动的地方（`SessionRowTrailingOwnerProps` 一带、`sidebar.workspaces`
的 children 表、标题那段 JSX），没把 `declare module '@deepseek-ai/dsh-client-ui-slots'` 的
模块路径框进上下文，所以 0.2.2-rc.5 和 0.2.3-alpha.3 都不用改就能打上。真打不上时脚本会打印
`.rej` 的处理办法：补丁一共四十多行，手工合一次比修冲突工具快。

`slot-catalog.ts` 不在补丁里。它是 `scripts/gen-client-catalog.ts` 生成的，改了 slots 之后
要更新就跑 `pnpm run gen-client-catalog`，别手工合。

## 验证

1. `pnpm run build` 过，`dsh web` 起来。
2. 侧栏标题变成「工作区 ⌄」，点开能看到三项；切到待办，标题变「待办 ⌄」。
3. 收起侧栏成图标条，标题不渲染，右边出现一个图标按钮。
4. 不用补丁时再确认一遍底部开关还在（回归）。

## 回滚

```sh
cd /path/to/dsh-checkout
git apply -R /Users/leeo/Documents/workspace-ds/plugin/dsh-project/patch/ui-workspace-sidebar-header.patch
pnpm run build
```

## 长期

这是本地补丁，每次升级都要重放一次，不好受。正经做法是给 `deepseek-harness` 提一个
加这两个槽的 PR：改动小、向后兼容、默认行为不变。上游合了之后，这个目录整个删掉即可，
`client.js` 不改——它按槽名注册，名字对上就生效。