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
  ['edits a todo title and scope through its own route', /\/todos\/edit/],
  ['reads the last activity from the session list', /row\.updatedAt/],
  ['reads live session status from the slot hook', /props\.useSessionStatus/],
  ['shows the running state on todo rows', /todoStatusWorking/],
  ['shows the approval state on todo rows', /todoStatusApproval/],
  ['spins the running marker like the shared state dot', /dwc-todo-spin-arc/],
  ['keeps the new-todo action icon-only', /aria-label': t\('todoNewTitle'\)/],
  ['marks the todo whose session is open in the main view', /dwc-todo-item' \+ \(isCurrent/],
  ['makes the whole card open its session', /key: todo\.id,\s*\n\s*onClick: openSession/],
  ['keeps the card meta line on one row', /dwc-todo-item-meta\{[^}]*white-space:nowrap/],
  ['skips Enter while the input method is composing', /event\.isComposing === true/],
  ['hands off the committed status, not the preview draft', /tidyHandoff\(sessions, newId, committedStatus/],
  ['uses a one-unit scope label', /todoScopeOne/],
  ['reads the open session from the main-view retain count', /retainedBy\.mainView/],
  ['shows the session last activity on each todo row', /todoLastActive/],
  ['labels the todo trigger with the todo title', /todo\.title \|\| sessionTitle/],
  ['deletes a todo through its own route', /\/todos\/delete/],
  ['offers edit on every row', /todoEditDialog\(todo, t, services, refresh\)/],
  ['prefills the edit dialog with the saved scope', /Array\.isArray\(todo\.scope\) \? todo\.scope\.join/],
  ['marks the delete item in the row menu apart', /dwc-mode-item' \+ \(entry\.danger \? ' is-danger' : ''\)/],
  ['tidy carries the todo id into commit', /payload\.todoId = todoId/],
]

for (const [name, pattern] of checks) {
  assert.match(source, pattern, name)
  console.log('ok   ' + name)
}

assert.equal((source.match(/imeComposing\(titleInput\)/g) ?? []).length, 2, 'both todo dialogs guard IME Enter')
console.log('ok   both todo dialogs guard IME Enter')

assert.doesNotMatch(source, /sidebarRightTabs|sidebar\.right\.pane\.tab|openTab\(/, 'must not use the sidebar tab system')
assert.doesNotMatch(source, /createPortal|aria-modal|dwc-overlay/, 'must not build a masked modal or portal')
assert.doesNotMatch(source, /dsh-project-token/, 'must not depend on a page token')
assert.doesNotMatch(source, /require\('@deepseek-ai\/dsh-client-ui-primitives'\)/, 'must not import client primitives')
console.log('ok   no sidebar tabs, portal, mask, page token, or client-primitive import')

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
  'shell.overlay',
  'sidebar.footer.action',
  'sidebar.workspaces.header.label',
  'sidebar.workspaces.header.action',
])
assert.equal(registrations.length, 5)
assert.equal(registrations[0].options.id, 'project')
assert.equal(registrations[1].options.id, 'project')
assert.equal(registrations[2].options.id, 'project-todos')
assert.equal(registrations[3].options.name, 'sidebar.workspaces.header.label')
assert.equal(registrations[4].options.name, 'sidebar.workspaces.header.action')
assert.equal(registrations[4].options.id, 'project-view-switch')
assert.equal(typeof registrations[0].component, 'function')
assert.equal(styleNodes.length, 1)
console.log('ok   installs its stylesheet once at plugin load')
console.log('ok   factory and apply register the header button and overlay panel')
console.log('\nall client checks passed')
