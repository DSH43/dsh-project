/**
 * 客户端模块的静态与运行形状检查。
 * 运行：node test-client.mjs
 */

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

execFileSync(process.execPath, ['--check', new URL('./client.js', import.meta.url).pathname], { stdio: 'inherit' })

const source = readFileSync(new URL('./client.js', import.meta.url), 'utf8')
const checks = [
  ['registers under the package id', /__ModuleLoader__\.load\(\{\s*\n\s*id: 'dsh-project'/],
  ['registers the header utility button', /ctx\.slots\.inject\('conversation\.session\.header\.utilities'/],
  ['renders the panel through the overlay slot', /ctx\.slots\.inject\('shell\.overlay'/],
  ['reads the route base meta', /dsh-project-base/],
  ['sends the same-origin marker header', /X-DSH-Project/],
  ['talks to the context route', /requestJson\('\/context'/],
  ['talks to the preview route', /requestJson\('\/preview'/],
  ['talks to the open route', /requestJson\('\/open'/],
  ['uses the shared control radius token', /--dsw-radius-md/],
  ['uses the editor layer token', /--dsw-alias-bg-layer-1/],
  ['keeps the panel without animation', /animation:none/],
  ['routes the trigger through the panel close handler', /panelRequestClose/],
  ['aligns the trigger icon on its own box', /\.dwc-icon\{display:inline-flex;align-items:center/],
  ['records the draft the editor loaded', /setBaseline\(body\)/],
  ['compares the editor against the loaded draft', /var touched = content !== baseline/],
  ['closes without a confirm when nothing was typed', /function requestClose\(\) \{\s*if \(touched\)/],
  ['reloads without a confirm when nothing was typed', /function reload\(\) \{\s*if \(touched\)/],
  ['hides the unsaved badge until something was typed', /touched \? h\('span', \{ className: 'dwc-dirty' \}/],
  ['adds a todo toggle beside the sidebar footer', /sidebar\.footer\.action/],
  ['registers the view menu in the workspace header', /slots\.inject\('sidebar\.workspaces\.header\.action'/],
  ['replaces the section label with a view dropdown', /slots\.inject\('sidebar\.workspaces\.header\.label'/],
  ['lets the label itself open the view menu', /function ViewLabel/],
  ['drops the duplicate header control when the label is shown', /if \(wide\) return null/],
  ['gives the header menu entry a list-slot id', /id: 'project-view-switch'/],
  ['shadows the workspace browser at a lower priority', /priority: -1/],
  ['shows the session name for todo sessions', /todoTriggerTitle/],
  ['skips the context fetch for todo sessions', /if \(isTodo\) \{\s*setPhase\('ready'\)/],
  ['keeps the todo panel on the status tab', /isTodo\s*\?\s*statusView/],
  ['opens the view menu outside the clipped header', /function todoModeMenuOpen/],
  ['collapses the row actions into an overflow trigger', /className: 'dwc-todo-more'/],
  ['opens the row menu outside the clipped sidebar', /function todoItemMenuOpen/],
  ['closes the row menu on scroll', /addEventListener\('scroll', close, true\)/],
  ['replaces the sidebar browser while todo mode is on', /slots\.inject\('sidebar\.workspaces'/],
  ['reads the todo list route', /\/todos\/list/],
  ['creates todos through the prepare and create routes', /\/todos\/prepare[\s\S]*\/todos\/create/],
  ['opens the new session inside the todo workspace', /sessions\.create\(\{ workspaceId: workspaceId \}\)/],
  ['collects a half-created todo', /function todoDiscardPrepared/],
  ['offers a one-click scratch session in the todo header', /todoQuickSession/],
  ['creates the scratch session from prepare without a todo record', /function todoQuickSession[\s\S]*?\/todos\/prepare[\s\S]*?todoStartSession\(services, prepared\.workspaceId, prepared\.cwd\)/],
  ['keeps one scratch creation in flight', /var QUICK_CREATING = false/],
  ['shows the busy spinner while the scratch session opens', /quickBusy \? spinRing/],
  ['lists scratch sessions from the shared todo cwd', /fact\.cwd !== state\.cwd/],
  ['gives scratch sessions their own group', /dwc-temp-head/],
  ['opens a scratch row in the todo list', /openTempSession/],
  ['waits for the session list before showing scratch rows', /snapshot\.phase !== 'ready'/],
  ['skips archived sessions in the scratch group', /archivedSessionIds/],
  ['filters subagent sessions out of the scratch group', /row\.origin === 'subagent'/],
  ['deletes a scratch session through the session purge route', /function tempPurgeSession[\s\S]*?\/plugins\/dsh-session-kit\/delete/],
  ['offers a delete action on scratch rows', /todoTempDeleteTitle/],
  ['uses the durable session title for scratch rows', /title: typeof row\.title === 'string'/],
  // 临时会话也是会话，侧栏「临时」组里得看得出在跑还是在等授权，不能只剩标题和时间。
  ['shares one live-status badge between todo and scratch rows', /function liveStatusBadge\(live, t\)/],
  ['marks scratch rows with the live session state', /var badge = liveStatusBadge\(typeof statusOf === 'function' \? statusOf\(row\.id\)/],
  ['keeps the scratch meta line when only the badge shows', /badge !== null \|\| row\.updatedAt > 0/],
  ['refreshes todos after a tidy moves the session', /if \(todoId !== undefined\) void todoLoad\(\)/],
  ['falls back to a todo cwd or the prepared cwd', /fromHost !== '' \? fromHost/],
  ['edits a todo title and scope through its own route', /\/todos\/edit/],
  ['reads the last activity from the session list', /row\.updatedAt/],
  ['sorts open todos by session activity as the tie-break', /var activityTimeOf = function \(todo\)[\s\S]*?open\.sort\(function \(left, right\) \{\s*var rank[\s\S]*?return activityTimeOf\(right\) - activityTimeOf\(left\)/],
  // 列表先看「现在在干什么」：跑着的、等人处理的压在空闲上面，时间只做同档内的次级排序。
  ['pins active todos above idle ones', /var rank = \(isActiveTodo\(right\) \? 1 : 0\) - \(isActiveTodo\(left\) \? 1 : 0\)/],
  ['counts running and waiting sessions as active', /live\.running === true \|\| live\.kind !== ''/],
  ['counts a running or pending tidy as active', /function \(todo\) \{\s*if \(runningTidy\(todo\.sessionId\) \|\| pendingTidy\(todo\.sessionId\)\) return true/],
  ['orders scratch rows active-first too', /var rank = \(isActiveSession\(right\.id\) \? 1 : 0\)/],
  ['falls back to the record time when the session is gone', /activityTimeOf = function \(todo\)[\s\S]*?Date\.parse\(typeof todo\.updatedAt/],
  ['reads live session status from the slot hook', /props\.useSessionStatus/],
  ['shows the running state on todo rows', /todoStatusWorking/],
  ['shows the approval state on todo rows', /todoStatusApproval/],
  ['spins the running marker like the shared state dot', /dwc-spin-arc/],
  // border 拼的环是四段直边加斜切，14px 下看着是方的；进度圈必须走 SVG 圆环。
  ['draws the dock progress ring with the shared svg spinner', /function spinRing[\s\S]*?dwc-spin-arc[\s\S]*?className: 'dwc-tidy-spin'/],
  ['keeps the new-todo action icon-only', /aria-label': t\('todoNewTitle'\)/],
  ['marks the todo whose session is open in the main view', /dwc-todo-item' \+ \(isCurrent/],
  ['makes the whole card open its session', /key: todo\.id,\s*\n\s*onClick: openSession/],
  ['keeps the card meta line on one row', /dwc-todo-item-meta\{[^}]*white-space:nowrap/],
  ['skips Enter while the input method is composing', /event\.isComposing === true/],
  ['shows the inherited summary in the status panel', /statusSection\('statusSummary', status\.summary\)/],
  ['renders the status panel as heading plus paragraphs, not a label column', /function statusSection[\s\S]*?dwc-status-heading[\s\S]*?dwc-status-para/],
  ['uses a one-unit scope label', /todoScopeOne/],
  ['reads the open session from the main-view retain count', /retainedBy\.mainView/],
  ['shows the session last activity on each todo row', /todoLastActive/],
  ['labels the todo trigger with the todo title', /todo\.title \|\| sessionTitle/],
  ['deletes a todo through its own route', /\/todos\/delete/],
  ['offers edit on every row', /todoEditDialog\(todo, t, services, refresh\)/],
  ['prefills the edit dialog with the saved scope', /Array\.isArray\(todo\.scope\) \? todo\.scope\.join/],
  ['marks the delete item in the row menu apart', /dwc-mode-item' \+ \(entry\.danger \? ' is-danger' : ''\)/],
  ['tidy carries the todo id into commit', /payload\.todoId = todoId/],
  ['docks the generating card above the composer', /'conversation\.input\.dock'[\s\S]*?id: 'project-tidy'/],
  ['puts the tidy preview in that same dock entry', /id: 'project-tidy'[\s\S]*?h\(TidyDock/],
  ['renders the preview as an inline card, not a shell', /function TidyConfirmCard[\s\S]*function TidyDock/],
  ['reports invalid json inside the card', /tidyConfirmSet\(\{\s*error: t\('tidyInvalidJson'/],
  ['auto-commits a clean tidy without the review card', /function runTidyFromPlan[\s\S]*?degraded !== ''[\s\S]*?tidyCommit\(sessionId, result, result\.data\.status, workspace, t, refresh, services, function \(\) \{\}\)/],
  ['still asks for a degraded result', /degraded !== ''\) \{\s*\n\s*tidyConfirmShow\(sessionId, result\.data/],
  ['routes the card confirm and the auto path through one commit', /function tidyCommit\(sessionId, result, status, workspace, t, refresh, services, close\)/],
  ['keeps the confirm card in the session that owns it', /function TidyConfirmCard[\s\S]*?String\(state\.sessionId\) !== String\(props\.sessionId\)[\s\S]*?return null/],
  ['keeps the generating row in the session being tidied', /function TidyProgressDock[\s\S]*?progress\.running && String\(progress\.sessionId\) === String\(props\.sessionId\)[\s\S]*?return null/],
  ['adds a status card to the blank-session dock', /'conversation\.input\.dock'[\s\S]*?id: 'project-home'/],
  ['shows the status card only while the session is blank', /function HomeStatusCard[\s\S]*?session\.blank === true[\s\S]*?if \(!blank \|\| status === null\) return null/],
  ['reads the card status through the existing read route', /function useProjectStatus[\s\S]*?basePath\(\) \+ '\/status\/read'/],
  ['retries the card read while the session is not live yet', /function useProjectStatus[\s\S]*?payload\.code === 'session\/not-live'[\s\S]*?setTimeout\(load, 500\)/],
  ['opens the existing panel from the card', /function HomeStatusCard[\s\S]*?panelSet\(\{ open: true, sessionId: sessionId, cwd: cwd \}\)/],
  // 整理后直接进的是普通会话（补过空回合），顶部得能看到上一轮；hero 的 dock 卡到不了那里。
  ['puts a continuation strip at the top of a continued conversation', /slots\.inject\('conversation\.hero\.frame'[\s\S]*?id: 'project-continue'/],
  ['renders the strip beside the scroll body, not around it', /function ContinueStrip[\s\S]*?return h\(React\.Fragment, null, strip, props\.children\)/],
  ['keeps the strip out of the blank hero', /function ContinueStrip[\s\S]*?props\.hero === true \|\| !fresh/],
  ['finds the visible session through its main-view retention', /function activeSessionIdOf[\s\S]*?retained\.mainView > 0/],
  ['drops the strip once the session has a prompt', /function isFreshSession[\s\S]*?meta\.lastPromptAt === null/],
  ['marks the tidied session in the sidebar row', /slots\.inject\('sidebar\.session\.row\.trailing'[\s\S]*?id: 'project-tidy-badge'/],
  ['shows the badge only on the session that owns the confirm', /function TidySessionBadge[\s\S]*?String\(state\.sessionId\) !== mine[\s\S]*?dwc-tidy-badge/],
  ['shows the running tidy on that session row', /function TidySessionBadge[\s\S]*?progress\.running && String\(progress\.sessionId\) === mine[\s\S]*?t\('tidyRunning'\)/],
  ['reports the running tidy on the todo item', /runningTidyNow[\s\S]*?tone: 'ongoing'[\s\S]*?t\('tidyRunning'\)/],
  ['gives the running tidy its own spinner style', /\.dwc-tidy-badge-spin\{color:var\(--dsw-alias-state-business-primary/],
  ['marks a todo row whose tidy waits for confirmation', /pendingTidy\(todo\.sessionId\) === true[\s\S]*?tone: 'review'/],
  ['closes the card through the store', /function tidyConfirmClose\(\) \{\s*tidyConfirmSet\(\{/],
  ['runs one tidy generation at a time', /TIDY_PLANNING = true/],
  ['reports a scratch session that could not open', /todoQuickOpenFailed/],
]

for (const [name, pattern] of checks) {
  assert.match(source, pattern, name)
  console.log('ok   ' + name)
}

// 临时会话只建会话，不写待办记录；准备阶段失败时要回收刚建出来的目录/空工作区。
const quickSession = source.slice(
  source.indexOf('function todoQuickSession'),
  source.indexOf('function todoDiscardPrepared'),
)
assert.notEqual(quickSession, '', 'quick session implementation found')
assert.doesNotMatch(quickSession, /\/todos\/create/, 'the scratch session must not write a todo record')
assert.match(quickSession, /todoDiscardPrepared\(prepared\)/, 'a failed scratch creation cleans up')
console.log('ok   the scratch session never writes a todo record')

assert.equal((source.match(/imeComposing\(titleInput\)/g) ?? []).length, 2, 'both todo dialogs guard IME Enter')
console.log('ok   both todo dialogs guard IME Enter')

// 生成阶段挂在输入框上方的 dock 槽，不再铺全屏遮罩。
assert.equal((source.match(/tidyBegin\(/g) ?? []).length, 3, 'both tidy entry points report progress through tidyBegin')
assert.doesNotMatch(source, /tidyOpen\(/, 'the tidy preview must not build a masked shell')
assert.doesNotMatch(source, /tidyPreview\(/, 'the tidy preview must not open its own shell')
console.log('ok   both tidy entry points report progress through the composer dock')

// 确认卡片和进度行共用同一个 dock 注册，切会话一起走；空白会话的接续卡再占一格。
assert.equal((source.match(/slots\.inject\('conversation\.input\.dock'/g) ?? []).length, 2, 'tidy dock + blank-session status card')
console.log('ok   one dock entry carries the progress row and confirm card, one carries the home status')

// 另一条会话在整理时，别的会话里不留任何一句提示。
assert.doesNotMatch(source, /tidyLoadingOther/, 'no tidy prompt on unrelated sessions')
console.log('ok   no tidy prompt leaks into unrelated sessions')

// 新会话不再收到假接续消息：摘要只进状态提示词和状态面板。
assert.doesNotMatch(source, /tidyHandoff/, 'tidy must not prompt the new session with a handoff')
console.log('ok   no handoff prompt in the new session')

assert.doesNotMatch(source, /sidebarRightTabs|sidebar\.right\.pane\.tab|openTab\(/, 'must not use the sidebar tab system')
assert.doesNotMatch(source, /createPortal|aria-modal|dwc-overlay/, 'must not build a masked modal or portal')
assert.doesNotMatch(source, /dsh-project-token/, 'must not depend on a page token')
assert.doesNotMatch(source, /require\('@deepseek-ai\/dsh-client-ui-primitives'\)/, 'must not import client primitives')
console.log('ok   no sidebar tabs, portal, mask, page token, or client-primitive import')

// 转圈只能画一次：border 环和 SVG 环不许同时留在源码里。
assert.doesNotMatch(source, /spin[^{}\n]*\{[^}]*border:\d+px solid/, 'the spinner must not be a border ring')
console.log('ok   no border-based spinner')

// 在无浏览器环境里跑一次 factory/apply：确认注册点和服务取值不会在加载时抛错。
globalThis.window = {
  __ModuleLoader__: {
    load(registration) {
      globalThis.__dwcRegistration = registration
    },
  },
}
const styleNodes = []
globalThis.document = {
  documentElement: { lang: 'zh' },
  createElement() {
    return {
      setAttribute() {},
      textContent: '',
      remove() {},
    }
  },
  head: {
    appendChild(node) { styleNodes.push(node) },
  },
  querySelector() { return null },
}

await import(new URL('./client.js', import.meta.url).href + '?runtime-shape')

const registration = globalThis.__dwcRegistration
assert.equal(registration.id, 'dsh-project')
assert.equal(typeof registration.factory, 'function')

const ReactStub = {
  createElement() { return null },
  Fragment: function Fragment() {},
  useState() { return [undefined, function () {}] },
  useEffect() {},
  useRef() { return { current: null } },
}
const module = registration.factory(name => {
  if (name === 'react') return ReactStub
  throw new Error('unexpected require: ' + name)
})
assert.equal(typeof module.apply, 'function')

const injections = []
const registrations = []
const fakeCtx = {
  get() { return undefined },
  effect(fn) { return fn() },
  slots: {
    inject(name, callback) {
      injections.push(name)
      callback()
    },
    register(options, component) {
      registrations.push({ options, component })
      return function () {}
    },
  },
}

module.apply(fakeCtx)
assert.deepEqual(injections, [
  'conversation.session.header.utilities',
  'conversation.input.dock',
  'conversation.input.dock',
  'conversation.hero.frame',
  'shell.overlay',
  'sidebar.footer.action',
  'sidebar.workspaces.header.label',
  'sidebar.workspaces.header.action',
  'sidebar.session.row.trailing',
])
assert.equal(registrations.length, 9)
assert.equal(registrations[0].options.id, 'project')
assert.equal(registrations[1].options.id, 'project-tidy')
assert.equal(registrations[2].options.id, 'project-home')
assert.equal(registrations[3].options.id, 'project-continue')
assert.equal(registrations[4].options.id, 'project')
assert.equal(registrations[5].options.id, 'project-todos')
assert.equal(registrations[6].options.name, 'sidebar.workspaces.header.label')
assert.equal(registrations[7].options.name, 'sidebar.workspaces.header.action')
assert.equal(registrations[7].options.id, 'project-view-switch')
assert.equal(registrations[8].options.name, 'sidebar.session.row.trailing')
assert.equal(registrations[8].options.id, 'project-tidy-badge')
assert.equal(typeof registrations[0].component, 'function')
assert.equal(styleNodes.length, 1)
console.log('ok   installs its stylesheet once at plugin load')
console.log('ok   factory and apply register the header button and overlay panel')
console.log('\nall client checks passed')
