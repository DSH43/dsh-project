/**
 * dsh-project 客户端模块。
 *
 * 会话头部右侧 utility 行一个「工作区名」按钮，点开在右侧出现独立编辑面板
 * （`shell.overlay` slot，固定位置，无遮罩、无动画），再点关闭。按钮常态用
 * 主题蓝表示插件已启用；打开/关闭不再附加额外视觉状态。
 *
 * 数据走同源 HTTP（host.js 的 /plugins/dsh-project/*）。切会话时面板
 * 只隐藏不卸载，草稿保留。
 */

window.__ModuleLoader__.load({
  id: 'dsh-project',
  factory: function (require) {
    var React = require('react')
    var h = React.createElement
    var useState = React.useState
    var useEffect = React.useEffect
    var useRef = React.useRef

    var NS = 'project'
    var BASE_META = 'dsh-project-base'
    var DEFAULT_BASE = '/plugins/dsh-project'

    var STRINGS = {
      zh: {
        context: '上下文',
        tabTitle: '上下文',
        triggerTitle: '编辑 {name} 的项目',
        title: '项目',
        subtitle: '本工作区的项目背景与状态，注入这里每个会话的系统提示词。',
        active: '已生效',
        notSet: '未填写',
        loading: '加载中…',
        loadFailed: '加载失败：{message}',
        hostNotReady: '读不到 Host 接口（{message}）。先刷新页面；仍然失败再重启 dsh web。',
        emptyNotice: '这个工作区还没有上下文。模板已经放进编辑器，填好后保存即可生效。',
        clearedNotice: '磁盘上的上下文没有有效内容，模板已经放进编辑器；保存后才会重新注入。',
        edit: '编辑',
        preview: '预览注入',
        previewHint: '按已保存版本生成的提示词；编辑器的改动保存后才进入这里。',
        previewEmpty: '还没有内容。保存后这里会显示实际注入的文本。',
        previewFailed: '预览加载失败：{message}',
        refresh: '刷新预览',
        structure: '结构',
        freeform: '自由格式',
        structureHint: '点一节跳到对应位置。标题只是约定，内容可以自由写。',
        filled: '已填写',
        empty: '待填写',
        save: '保存',
        saving: '保存中…',
        saved: '已保存，本工作区下一次提问就会带上新上下文。',
        savedEmpty: '已保存。当前没有有效内容，本工作区不再注入上下文。',
        saveFailed: '保存失败：{message}',
        conflict: '磁盘上的上下文已被其他窗口或外部编辑器改过。你的修改还在编辑器里：可以覆盖磁盘版本，或加载磁盘版本放弃修改。',
        overwrite: '覆盖磁盘版本',
        overwriteConfirm: '保存会覆盖磁盘上更新的版本，且无法撤销。确定覆盖？',
        conflictReload: '加载磁盘版本',
        reload: '重新加载',
        reloadConfirm: '放弃当前修改，重新加载磁盘版本？',
        emptySaveConfirm: '整篇没有有效内容，保存后本工作区不再注入上下文。仍然保存？',
        keepFilling: '继续填写',
        saveAnyway: '仍然保存',
        discard: '放弃修改',
        keepEditing: '继续编辑',
        open: '用系统应用打开',
        openMissing: '保存一次之后才能在系统应用里打开。',
        openFailed: '打开失败：{message}',
        chars: '{n} 字',
        updatedAt: '更新于 {time}',
        dirty: '未保存',
        editorLabel: '项目 Markdown',
        noContent: '上下文为空。直接写，或点「重新加载」恢复模板。',
        notRegistered: '这个目录没有注册成工作区，实际写入位置以上面显示的路径为准。',
        close: '关闭',
        closeConfirm: '有未保存的修改，确定关闭上下文面板？',
        jump: '跳到这一节',
        statusTab: '项目状态',
        statusEmpty: '还没有整理过。在会话里输入 /tidy 生成。',
        statusMissing: '状态接口不可用，确认 dsh-project 插件已经加载。',
        statusFailed: '读取状态失败：{message}',
        statusRefresh: '刷新状态',
        statusSummary: '上一轮',
        statusGoal: '整体目标',
        statusState: '当前状态',
        statusDoing: '在做',
        statusTodo: '待办',
        statusDecisions: '决策',
        statusRules: '规则',
        statusNext: '下一步',
        statusUpdated: '整理于 {time}',
        homeStatusTitle: '上次整理',
        homeStatusOpen: '查看项目状态',
        tidyLabel: '整理',
        tidyDescription: '把结论写成项目状态，换一个新会话接着干，旧会话删掉',
        tidyTitle: '整理当前会话',
        tidyLoading: '正在生成项目状态…',
        tidyBusy: '已经在生成一次整理了，等它出结果',
        tidyLoadingElapsed: '正在生成项目状态…已等待 {s} 秒',
        tidyTimeout: '请求超时，没有收到 Host 的响应。',
        tidyCreateFailed: '创建新会话失败：{message}',
        tidyNoWorkspace: '找不到这条会话属于哪个目录，状态没写，旧会话也没动。',
        tidySwitchFailed: '状态已经写进新会话，但没能自动切过去：{message}。新会话在侧栏，旧的还在。',
        tidyCanceled: '没能创建新会话，已取消。旧会话和状态都没有改动。',
        tidyEdit: '编辑 JSON',
        tidyView: '退出编辑',
        tidyCancel: '取消',
        tidyDegradedTimeout: '模型这次超时了，先沿用上一版状态；可以直接改再确认。',
        tidyDegradedTruncated: '模型输出被截断，先沿用上一版状态；可以直接改再确认。',
        tidyDegradedFallback: '模型这次没整理出状态，先放一段对话原文摘要；请检查或直接改，再确认。',
        tidyCompactSkipped: '（compact 没跑：{reason}）',
        tidyConfirm: '整理并换会话',
        tidyDone: '整理完成',
        tidyDoneHint: '整理结果已经生成，打开这条会话确认。',
        tidyRunning: '整理中',
        tidyRunningHint: '这条会话正在整理，切进去看进度。',
        tidyInvalidJson: 'JSON 解析失败：{message}',
        tidyPlanFailed: '生成状态失败：{message}',
        tidyCommitFailed: '写入状态失败：{message}',
        tidyLeftover: '新会话已经开好，但旧会话没删掉：{message}。重启 dsh 后可以在侧栏手动删。',
        tidyUnknown: '未知错误',
        diffTitle: '与上次相比',
        diffFirst: '这是第一次整理，没有比较对象。',
        diffNone: '和上次一样。',
        diffFromSeed: '上次的状态来自上一个会话的种子。',
        statusScope: '工作范围',
        todoMode: '待办',
        todoWorkspace: '工作区',
        todoSwitch: '切换视图',
        todoView: '视图',
        todoModeHint: '在侧栏列出待办，每条待办是一个可以持续整理的会话',
        todoPanelSubtitle: '只看这条待办自己的状态；工作区上下文不参与待办会话。',
        todoTriggerTitle: '查看「{name}」的状态',
        todoNew: '新建',
        todoNewTitle: '新建待办',
        todoMore: '更多操作',
        todoTitleLabel: '标题',
        todoTitlePlaceholder: '这件待办要做成什么',
        todoScopeLabel: '工作范围',
        todoScopePlaceholder: '一行一个目录的绝对路径（可选）',
        todoScopeHint: '只按目录授权；填文件会自动换成它所在的目录。',
        todoScopeInvalid: '范围只收绝对路径：{path}',
        todoCreate: '创建并打开',
        todoCreating: '创建中…',
        todoCreateFailed: '创建待办失败：{message}',
        todoQuickTitle: '新建临时会话',
        todoQuickFailed: '创建临时会话失败：{message}',
        todoQuickOpenFailed: '临时会话已经建好，但没能切过去：{message}。可以在待办列表的「临时」分组里找到它。',
        todoQuickNoSessions: '这个 dsh 版本没有会话服务，建不了临时会话。',
        todoTemp: '临时 {n}',
        todoTempUntitled: '空白会话',
        todoTempDeleteTitle: '删除临时会话',
        todoTempDeleteConfirm: '删除「{title}」？这条会话会被删掉，不能撤销。',
        todoTempDeleteFailed: '删除临时会话失败：{message}',
        todoEmpty: '还没有待办。',
        todoEmptyHint: '新建一条，它自带一个会话，之后可以反复整理；只想先随便聊，点标题栏的新建临时会话。',
        todoRefresh: '刷新',
        todoLoadFailed: '读取待办失败：{message}',
        todoTidy: '整理',
        todoEdit: '编辑',
        todoEditTitle: '编辑待办',
        todoEditFailed: '保存失败：{message}',
        todoSave: '保存',
        todoLastActive: '{time}',
        todoStatusWorking: '工作中',
        todoStatusApproval: '需要授权',
        todoStatusReview: '待确认',
        todoStatusAnswer: '待回答',
        todoStatusFinished: '已结束',
        todoStatusIdle: '空闲',
        todoDelete: '删除',
        todoDeleteTitle: '删除待办',
        todoDeleteConfirm: '删除「{title}」？记录、草稿目录、工作区和它的会话都会删掉，不能撤销。',
        todoDeleteFailed: '删除失败：{message}',
        todoDeleteSessionLeft: '待办已删除，但会话没删掉：{message}。可以在侧栏手动删。',
        todoClose: '关闭',
        todoCloseTitle: '关闭待办',
        todoCloseConfirm: '关闭「{title}」？这条会移到「已完成」，当前会话会被删除，不能撤销。',
        todoCloseFailed: '关闭失败：{message}',
        todoSessionMissing: '会话不存在',
        todoSessionMissingHint: '这条待办的会话已经被删掉，可以重开一条。',
        todoReopen: '重开',
        todoReopenFailed: '重开失败：{message}',
        todoUpdated: '{time}',
        todoDone: '已完成',
        todoDoneCount: '已完成 {n}',
        todoNoScope: '未设范围',
        todoScopeOne: '{n} 个目录',
        todoScopeCount: '{n} 个目录',
        todoCancel: '取消',

      },
      en: {
        context: 'Context',
        tabTitle: 'Context',
        triggerTitle: 'Edit the project for {name}',
        title: 'Project',
        subtitle: 'Project background and status for this workspace, injected into every session here.',
        active: 'Active',
        notSet: 'Not set',
        loading: 'Loading…',
        loadFailed: 'Load failed: {message}',
        hostNotReady: 'Cannot reach the Host route ({message}). Refresh the page first; restart dsh web only if that fails.',
        emptyNotice: 'This workspace has no context yet. The template is in the editor; fill it in and save to activate it.',
        clearedNotice: 'The saved context has no effective content. The template is in the editor; save it to inject a context again.',
        edit: 'Edit',
        preview: 'Preview injection',
        previewHint: 'The prompt generated from the saved version; edits reach it only after saving.',
        previewEmpty: 'No content yet. The injected text appears here after you save.',
        previewFailed: 'Preview failed: {message}',
        refresh: 'Refresh preview',
        structure: 'Structure',
        freeform: 'free-form',
        structureHint: 'Click a section to jump to it. Headings are a convention; the body is free-form.',
        filled: 'Filled',
        empty: 'Empty',
        save: 'Save',
        saving: 'Saving…',
        saved: 'Saved. The next question in this workspace will use the new context.',
        savedEmpty: 'Saved. There is no effective content, so this workspace no longer injects a context.',
        saveFailed: 'Save failed: {message}',
        conflict: 'The context changed on disk in another window or editor. Your edits are still here: overwrite the disk version or load it and discard your edits.',
        overwrite: 'Overwrite disk version',
        overwriteConfirm: 'Saving overwrites the newer disk version and cannot be undone. Overwrite?',
        conflictReload: 'Load disk version',
        reload: 'Reload',
        reloadConfirm: 'Discard your edits and reload the disk version?',
        emptySaveConfirm: 'There is no effective content; saving removes the context from this workspace. Save anyway?',
        keepFilling: 'Keep filling',
        saveAnyway: 'Save anyway',
        discard: 'Discard',
        keepEditing: 'Keep editing',
        open: 'Open in system app',
        openMissing: 'Save once before opening it in the system app.',
        openFailed: 'Open failed: {message}',
        chars: '{n} chars',
        updatedAt: 'Updated {time}',
        dirty: 'Unsaved',
        editorLabel: 'Project context Markdown',
        noContent: 'The context is empty. Start typing, or reload the template.',
        notRegistered: 'This directory is not registered as a workspace; the path above is the actual target.',
        close: 'Close',
        closeConfirm: 'You have unsaved edits. Close the context panel anyway?',
        jump: 'Jump to this section',
        statusTab: 'Status',
        statusEmpty: 'Nothing tidied yet. Run /tidy in the session.',
        statusMissing: 'The status route is unavailable; confirm the dsh-project plugin loaded.',
        statusFailed: 'Could not read status: {message}',
        statusRefresh: 'Refresh status',
        statusSummary: 'Previous round',
        statusGoal: 'Overall goal',
        statusState: 'Current state',
        statusDoing: 'Doing',
        statusTodo: 'To do',
        statusDecisions: 'Decisions',
        statusRules: 'Rules',
        statusNext: 'Next',
        statusUpdated: 'Tidied {time}',
        homeStatusTitle: 'Last tidy',
        homeStatusOpen: 'Open project status',
        tidyLabel: 'Tidy',
        tidyDescription: 'Write the conclusions into project status, continue in a new session, delete the old one',
        tidyTitle: 'Tidy this session',
        tidyLoading: 'Generating project status…',
        tidyBusy: 'A tidy is already generating — wait for its result',
        tidyLoadingElapsed: 'Generating project status… {s}s so far',
        tidyTimeout: 'The request timed out without a response from the Host.',
        tidyCreateFailed: 'Could not create the new session: {message}',
        tidyNoWorkspace: 'Could not tell which directory this session belongs to. Nothing was written and the old session is untouched.',
        tidySwitchFailed: 'Status is in the new session, but switching to it failed: {message}. The new session is in the sidebar; the old one is still here.',
        tidyCanceled: 'Could not create the new session, so nothing changed. The old session and its status are untouched.',
        tidyEdit: 'Edit JSON',
        tidyView: 'Done editing',
        tidyCancel: 'Cancel',
        tidyDegradedTimeout: 'The model timed out, so the previous status is shown; edit it before confirming.',
        tidyDegradedTruncated: 'The model output was truncated, so the previous status is shown; edit it before confirming.',
        tidyDegradedFallback: 'The model did not produce a status, so a raw excerpt is shown; review or edit it before confirming.',
        tidyCompactSkipped: ' (compaction skipped: {reason})',
        tidyConfirm: 'Tidy and switch',
        tidyDone: 'Tidy done',
        tidyDoneHint: 'The tidy result is ready — open this session to confirm.',
        tidyRunning: 'Tidying',
        tidyRunningHint: 'This session is being tidied — open it to see the progress.',
        tidyInvalidJson: 'Invalid JSON: {message}',
        tidyPlanFailed: 'Could not generate status: {message}',
        tidyCommitFailed: 'Could not write status: {message}',
        tidyLeftover: 'The new session is ready, but the old one could not be deleted: {message}. Delete it from the sidebar after restarting dsh.',
        tidyUnknown: 'unknown error',
        diffTitle: 'Compared with last time',
        diffFirst: 'First tidy for this session; nothing to compare.',
        diffNone: 'No changes.',
        diffFromSeed: 'The previous status is the seed left by the previous session.',
        statusScope: 'Scope',
        todoMode: 'Todos',
        todoWorkspace: 'Workspaces',
        todoSwitch: 'Switch view',
        todoView: 'View',
        todoModeHint: 'List todos in the sidebar; each todo is a session you can keep tidying',
        todoPanelSubtitle: 'This todo\'s own status only; the workspace context does not apply to todo sessions.',
        todoTriggerTitle: 'Open status for {name}',
        todoNew: 'New',
        todoNewTitle: 'New todo',
        todoMore: 'More actions',
        todoTitleLabel: 'Title',
        todoTitlePlaceholder: 'What this todo should achieve',
        todoScopeLabel: 'Scope',
        todoScopePlaceholder: 'One absolute directory per line (optional)',
        todoScopeHint: 'Access is granted per directory; a file path becomes its parent directory.',
        todoScopeInvalid: 'Scope only accepts absolute paths: {path}',
        todoCreate: 'Create and open',
        todoCreating: 'Creating…',
        todoCreateFailed: 'Could not create the todo: {message}',
        todoQuickTitle: 'New scratch session',
        todoQuickFailed: 'Could not create the scratch session: {message}',
        todoQuickOpenFailed: 'The session was created, but switching to it failed: {message}. You can find it in the Scratch group of the todo list.',
        todoQuickNoSessions: 'This dsh build has no session service, so no session can be created.',
        todoTemp: 'Scratch {n}',
        todoTempUntitled: 'Blank session',
        todoTempDeleteTitle: 'Delete scratch session',
        todoTempDeleteConfirm: 'Delete “{title}”? The session is removed; this cannot be undone.',
        todoTempDeleteFailed: 'Could not delete the scratch session: {message}',
        todoEmpty: 'No todos yet.',
        todoEmptyHint: 'Create one; it gets its own session and can be tidied repeatedly. To just start talking, use New scratch session in the header.',
        todoRefresh: 'Refresh',
        todoLoadFailed: 'Could not load todos: {message}',
        todoTidy: 'Tidy',
        todoEdit: 'Edit',
        todoEditTitle: 'Edit todo',
        todoEditFailed: 'Could not save the todo: {message}',
        todoSave: 'Save',
        todoLastActive: '{time}',
        todoStatusWorking: 'Working',
        todoStatusApproval: 'Needs approval',
        todoStatusReview: 'Needs review',
        todoStatusAnswer: 'Needs answer',
        todoStatusFinished: 'Finished',
        todoStatusIdle: 'Idle',
        todoDelete: 'Delete',
        todoDeleteTitle: 'Delete todo',
        todoDeleteConfirm: 'Delete “{title}”? Its record, draft folder, workspace and session are all removed. This cannot be undone.',
        todoDeleteFailed: 'Delete failed: {message}',
        todoDeleteSessionLeft: 'The todo is gone, but its session was not deleted: {message}. You can delete it from the sidebar.',
        todoClose: 'Close',
        todoCloseTitle: 'Close todo',
        todoCloseConfirm: 'Close “{title}”? It moves to Done and its current session is deleted; this cannot be undone.',
        todoCloseFailed: 'Close failed: {message}',
        todoSessionMissing: 'Session missing',
        todoSessionMissingHint: 'The session for this todo was deleted. You can reopen one.',
        todoReopen: 'Reopen',
        todoReopenFailed: 'Reopen failed: {message}',
        todoUpdated: '{time}',
        todoDone: 'Done',
        todoDoneCount: 'Done ({n})',
        todoNoScope: 'No scope',
        todoScopeOne: '{n} dir',
        todoScopeCount: '{n} dirs',
        todoCancel: 'Cancel',

      },
    }

    var ICON_CONTEXT = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.6" y="2.6" width="10.8" height="10.8" rx="2.6"/><path d="M5.6 6.1h4.8M5.6 8.3h4.8M5.6 10.5h3"/></svg>'
    var ICON_OPEN = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="3"/><path d="M6.5 9.5l3.5-3.5M7 6h3v3"/></svg>'
    // 刷新和新建直接抄 dsh 的 refresh-outline / plus-outline（regular 1px 描边），
    // 别自己画一套风格对不上的。
    var ICON_REFRESH = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><path d="M14.5001 8C14.5 9.28552 14.1188 10.5422 13.4045 11.611C12.6903 12.6799 11.6752 13.5129 10.4875 14.0049C9.29982 14.4968 7.99295 14.6255 6.73212 14.3747C5.4713 14.124 4.31314 13.505 3.4041 12.596C2.49514 11.687 1.87614 10.5288 1.62537 9.26798C1.37459 8.00716 1.50331 6.70028 1.99525 5.51261C2.48719 4.32494 3.32025 3.30981 4.3891 2.59557C5.45795 1.88134 6.71458 1.50008 8.0001 1.5C9.9001 1.5 11.7001 2.3 13.0001 3.6L14.5001 5.1"></path><path d="M14.4999 1.5V5.1H10.8999"></path></svg>'
    var ICON_EYE = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.6 8s2.4-4.2 6.4-4.2S14.4 8 14.4 8s-2.4 4.2-6.4 4.2S1.6 8 1.6 8z"/><circle cx="8" cy="8" r="1.9"/></svg>'
    var ICON_CLOSE = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>'
    var ICON_SAVE = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 2.8h8.2l2.2 2.2v8.2H2.8z"/><path d="M5.5 2.8v3.4h4.4V2.8"/><path d="M5.5 13.2V9.6h5v3.6"/></svg>'
    var ICON_TODO = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.4" y="3" width="11.2" height="10" rx="2.2"/><path d="M5.2 6.2l1.2 1.2 2-2M5.2 10l1.2 1.2 2-2M10.2 6.6h1.4M10.2 10.4h1.4"/></svg>'
    var ICON_ADD = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><path d="M8 2V14"></path><path d="M2 8H14"></path></svg>'
    // 和 dsh 图标集里的 new-chat-outline 同一路径，语义是「开一条新会话」。
    var ICON_NEW_CHAT = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke-width="1.2" aria-hidden="true"><path d="M2.37091 11.2501C1.58745 9.89288 1.32067 8.29835 1.61969 6.76006C1.91872 5.22177 2.76342 3.8433 3.99826 2.87846C5.2331 1.91362 6.77494 1.42737 8.33988 1.50925C9.90482 1.59113 11.3875 2.23562 12.5149 3.32406C13.6425 4.41269 14.3387 5.87206 14.4754 7.4334C14.612 8.99474 14.18 10.5529 13.2587 11.8209C12.3375 13.0888 10.9891 13.9813 9.46194 14.3337C8.18691 14.628 6.85895 14.5294 5.64989 14.0605C5.1712 13.8748 4.76962 13.4932 4.26534 13.3967C3.67413 13.2835 2.95257 13.5598 2.03794 14.3337" stroke="currentColor"></path><path d="M8 5V11" stroke="currentColor"></path><path d="M5 8H11" stroke="currentColor"></path></svg>'
    // 运行中的圈是 dsh StateDot 的 ongoing 造型：一圈淡轨道 + 呼吸的弧，整组匀速转。
    // 用 SVG 画圆，不用 border：border 拼出来的环是四段直边加斜切口，14px 下看着是方的。
    function spinRing(props) {
      var size = props.size || 12
      return h('svg', {
        className: 'dwc-spin' + (props.className ? ' ' + props.className : ''),
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        'aria-hidden': 'true',
      },
      h('g', { className: 'dwc-spin-motion' },
        h('circle', { className: 'dwc-spin-track', cx: 12, cy: 12, r: 9.5 }),
        h('circle', { className: 'dwc-spin-arc', cx: 12, cy: 12, r: 9.5 })))
    }
    var ICON_CHEVRON = '<svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>'
    var ICON_MORE = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12.5" cy="8" r="1.1"/></svg>'

    var CSS = [
      '/* ===== dsh-project ===== */',
      '.dwc-trigger{display:inline-flex;align-items:center;gap:6px;height:28px;max-width:220px;overflow:hidden;box-sizing:border-box;padding:0 6px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-state-business-primary,var(--dsw-static-deepseek-400,#679efe));font:inherit;font-size:12px;line-height:18px;cursor:pointer;white-space:nowrap}',
      '.dwc-trigger svg{display:block;width:14px;height:14px;flex:none}',
      '.dwc-icon{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;flex:none;line-height:0}',
      '.dwc-name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;max-width:140px;line-height:18px}',
      '.dwc-kind{flex:none;color:var(--dsw-alias-label-tertiary);font-size:11px}',
      '@media (hover:hover){.dwc-trigger:hover{color:var(--dsw-alias-label-primary)}}',
      '.dwc-trigger:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}',
      '.dwc-panel{position:fixed;top:calc(var(--dsh-frame-top-clearance,0px) + 56px);right:0;bottom:0;z-index:1100;width:min(420px,100vw);box-sizing:border-box;display:flex;flex-direction:column;gap:10px;padding:14px 16px 16px;overflow:hidden;background:var(--dsw-alias-bg-layer-1);border-left:0.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;animation:none;transition:none;pointer-events:auto}',
      '.dwc-panel-top{display:flex;align-items:flex-start;gap:8px;flex:none}',
      '.dwc-head{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}',
      '.dwc-title-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}',
      '.dwc-ws{margin:0;font-size:15px;line-height:22px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dwc-chip{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:999px;font-size:11px;line-height:16px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);flex:none}',
      '.dwc-chip.is-active{color:var(--dsw-alias-state-success-primary)}',
      '.dwc-sub{margin:0;font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}',
      '.dwc-path{margin:0;display:flex;gap:6px;align-items:center;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);min-width:0}',
      '.dwc-path code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;padding:1px 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      '.dwc-toolbar{display:flex;align-items:center;gap:4px;flex:none;min-width:0;height:30px;border-bottom:0.5px solid var(--dsw-alias-border-l2)}',
      '.dwc-tab{height:30px;padding:0 2px;margin-right:16px;border:none;border-radius:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;white-space:nowrap}',
      '.dwc-tab.is-active{background:transparent;color:var(--dsw-alias-label-primary);box-shadow:inset 0 -2px 0 var(--dsw-alias-state-business-primary)}',
      '@media (hover:hover){.dwc-tab:not(.is-active):hover{color:var(--dsw-alias-label-primary)}}',
      '.dwc-spacer{flex:1}',
      '.dwc-iconbtn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;flex:none}',
      '@media (hover:hover){.dwc-iconbtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.dwc-iconbtn:disabled{opacity:.4;cursor:not-allowed}',
      '.dwc-iconbtn.is-active{color:var(--dsw-alias-state-business-primary)}',
      '.dwc-structure{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;flex:none;margin-top:2px}',
      '.dwc-section{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 2px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11px;line-height:16px;cursor:pointer;white-space:nowrap}',
      '@media (hover:hover){.dwc-section:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.dwc-section-dot{flex:none;width:5px;height:5px;border-radius:50%;align-self:center;box-shadow:inset 0 0 0 1px var(--dsw-alias-label-tertiary)}',
      '.dwc-section.is-filled{color:var(--dsw-alias-label-secondary)}',
      '.dwc-section.is-filled .dwc-section-dot{background:var(--dsw-alias-state-success-primary);box-shadow:none}',
      '.dwc-notice{flex:none;display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-active);color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:17px;overflow-wrap:anywhere}',
      '.dwc-notice.is-error{color:var(--dsw-alias-state-error-primary)}',
      '.dwc-notice.is-ok{color:var(--dsw-alias-state-success-primary)}',
      '.dwc-notice.is-warn{color:var(--dsw-alias-state-warn-label)}',
      '.dwc-notice button{flex:none;border:none;background:transparent;color:inherit;font:inherit;font-size:11.5px;text-decoration:underline;cursor:pointer;padding:0}',
      '.dwc-editor{display:flex;flex:1;min-height:120px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);overflow:hidden;background:var(--dsw-alias-bg-layer-1)}',
      '.dwc-editor:focus-within{border-color:var(--dsw-static-deepseek-400,#679efe)}',
      '.dwc-input{flex:1;min-width:0;margin:0;padding:10px 12px;border:none;outline:none;resize:none;background:transparent;color:var(--dsw-alias-label-primary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:20px;white-space:pre-wrap;overflow-wrap:break-word;overflow-y:auto;tab-size:2;caret-color:var(--dsw-static-deepseek-500,#4176e6)}',
      '.dwc-input::placeholder{color:var(--dsw-alias-label-tertiary)}',
      '.dwc-preview{display:block;flex:1;min-height:120px;margin:0;padding:10px 12px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);overflow:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;line-height:17px;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}',
      '.dwc-preview.is-empty{display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary);font-family:inherit;font-size:12px;text-align:center;padding:20px}',
      '.dwc-preview.is-error{color:var(--dsw-alias-state-error-primary);font-family:inherit;font-size:12px;display:flex;flex-direction:column;align-items:flex-start;gap:10px}',
      '.dwc-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:none}',
      '.dwc-meta{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}',
      '.dwc-dirty{font-size:11px;line-height:16px;color:var(--dsw-alias-state-warn-label)}',
      '.dwc-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;padding:0 10px;box-sizing:border-box;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;white-space:nowrap}',
      '.dwc-btn:disabled{cursor:not-allowed;opacity:.4}',
      '.dwc-btn:not(.is-primary){box-shadow:inset 0 0 0 var(--dsh-hairline-width,0.5px) var(--dsw-alias-border-l3)}',
      '.dwc-btn.is-primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}',
      '@media (hover:hover){.dwc-btn:not(.is-primary):hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)} .dwc-btn.is-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}}',
      '.dwc-btn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}',
      '.dwc-confirm{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 0 0;font-size:11.5px;line-height:17px;color:var(--dsw-alias-state-warn-label);flex:none}',
      '.dwc-status{display:block;flex:1;min-height:120px;padding:12px 14px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);overflow:auto;font-size:12px;line-height:18px}',
      '.dwc-status-section{margin-bottom:16px}',
      '.dwc-status-heading{margin:0 0 4px;font-size:13px;line-height:19px;font-weight:600;letter-spacing:.01em;color:var(--dsw-alias-label-primary)}',
      '.dwc-status-para{margin:0;font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;white-space:pre-wrap}',
      '.dwc-status-list{margin:0;padding-left:16px;color:var(--dsw-alias-label-secondary)}',
      '.dwc-status-list li{margin:1px 0;line-height:19px}',
      '.dwc-status-meta{margin-top:10px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.dwc-todo-toggle{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 7px;box-sizing:border-box;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;white-space:nowrap}',
      '.dwc-mode-trigger{display:inline-flex;align-items:center;gap:3px;flex:none;height:20px;padding:0 5px;box-sizing:border-box;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11px;line-height:16px;cursor:pointer;white-space:nowrap}',
      '@media (hover:hover){.dwc-mode-trigger:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.dwc-mode-trigger:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}',
      '.dwc-view-label{display:inline-flex;align-items:center;gap:3px;max-width:100%;min-width:0;margin:0;padding:0;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:inherit;font:inherit;line-height:inherit;cursor:pointer;white-space:nowrap}',
      '.dwc-view-label-text{min-width:0;overflow:hidden;text-overflow:ellipsis}',
      '@media (hover:hover){.dwc-view-label:hover{color:var(--dsw-alias-label-primary)}}',
      '.dwc-view-label:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}',
      '.dwc-mode-trigger.is-rail{width:36px;height:36px;padding:0;justify-content:center;border-radius:999px}',
      '.dwc-mode-menu{position:fixed;z-index:2147483600;display:flex;flex-direction:column;gap:1px;padding:4px;background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);box-shadow:0 8px 24px rgba(0,0,0,.28)}',
      '.dwc-mode-item{display:flex;align-items:center;justify-content:space-between;gap:10px;height:28px;padding:0 8px;box-sizing:border-box;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;text-align:left;white-space:nowrap}',
      '@media (hover:hover){.dwc-mode-item:hover{background:var(--dsw-alias-interactive-bg-hover)}}',
      '.dwc-mode-item.is-active{color:var(--dsw-alias-state-business-primary)}',
      '.dwc-mode-check{flex:none;font-size:11px;line-height:16px}',
      '.dwc-todo-toggle.is-active{color:var(--dsw-alias-state-business-primary)}',
      '@media (hover:hover){.dwc-todo-toggle:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.dwc-todo-count{flex:none;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:10px;line-height:16px;text-align:center;font-variant-numeric:tabular-nums}',
      '.dwc-todo-browser{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;padding:6px 8px 12px;overflow:auto}',
      '.dwc-todo-head{display:flex;align-items:center;gap:4px;flex:none;padding:2px 0 6px;min-width:0}',
      '.dwc-todo-head-title{flex:1;min-width:0;margin:0;font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dwc-todo-list{display:flex;flex-direction:column;gap:2px;flex:none}',
      '.dwc-todo-item{display:flex;flex-direction:column;gap:2px;padding:7px 8px;border-radius:var(--dsw-radius-sm);min-width:0}',
      '@media (hover:hover){.dwc-todo-item:hover{background:var(--dsw-alias-interactive-bg-hover)}}',
      '.dwc-todo-item.is-clickable{cursor:pointer}',
      '.dwc-todo-item.is-current{background:var(--dsw-alias-interactive-bg-active);box-shadow:inset 2px 0 0 var(--dsw-alias-state-business-primary)}',
      '.dwc-todo-item-top{display:flex;align-items:center;gap:4px;min-width:0}',
      '.dwc-todo-item-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-primary);background:none;border:none;padding:0;font-family:inherit;text-align:left;cursor:pointer}',
      '.dwc-todo-item-state{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dwc-todo-item-state.is-missing{color:var(--dsw-alias-state-warn-label)}',
      '.dwc-todo-item-meta{display:flex;gap:8px;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden}',
      '.dwc-todo-item-meta>span{flex:none;white-space:nowrap}',
      '.dwc-todo-status{display:inline-flex;align-items:center;gap:4px;flex:none;color:var(--dsw-alias-label-tertiary)}',
      '.dwc-todo-status.is-ongoing{color:var(--dsw-alias-label-secondary)}',
      '.dwc-todo-status.is-warning{color:var(--dsw-alias-state-warn-label)}',
      '.dwc-todo-status-icon{display:inline-flex;width:12px;height:12px;flex:none;line-height:0}',
      '.dwc-todo-dot{display:inline-block;width:6px;height:6px;flex:none;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}',
      '.dwc-todo-status.is-warning .dwc-todo-dot{background:var(--dsw-alias-state-warn-primary)}',
      '.dwc-todo-status.is-done .dwc-todo-dot{background:var(--dsw-alias-state-success-primary)}',
      '.dwc-todo-status.is-review{color:var(--dsw-alias-label-secondary)}',
      '.dwc-todo-status.is-review .dwc-todo-dot{background:var(--dsw-alias-state-success-primary)}',
      '.dwc-spin{flex:none;display:block}',
      '.dwc-spin-motion{transform-origin:center;animation:dwc-spin-rotate 1.5s linear infinite}',
      '.dwc-spin-track,.dwc-spin-arc{fill:none;stroke:currentColor;stroke-width:var(--dwc-spin-width,2);stroke-linecap:round}',
      '.dwc-spin-track{opacity:var(--dwc-spin-track-opacity,.25)}',
      '.dwc-spin-arc{stroke-dasharray:12 150;animation:dwc-spin-dash 1.5s ease-in-out infinite}',
      '@keyframes dwc-spin-rotate{to{transform:rotate(360deg)}}',
      '@keyframes dwc-spin-dash{0%{stroke-dasharray:12 150;stroke-dashoffset:0}50%{stroke-dasharray:24 150;stroke-dashoffset:-6}100%{stroke-dasharray:12 150;stroke-dashoffset:0}}',
      '@media (prefers-reduced-motion:reduce){.dwc-spin-motion,.dwc-spin-arc{animation:none}.dwc-spin-arc{stroke-dasharray:18 150;stroke-dashoffset:-3}}',
      '.dwc-todo-more{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;flex:none;padding:0;box-sizing:border-box;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}',
      '@media (hover:hover){.dwc-todo-more:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.dwc-todo-more.is-open{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dwc-todo-act{display:inline-flex;align-items:center;justify-content:center;height:24px;padding:0 6px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11px;line-height:16px;cursor:pointer;white-space:nowrap}',
      '@media (hover:hover){.dwc-todo-act:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.dwc-mode-item.is-danger{color:var(--dsw-alias-state-error-primary)}',
      '@media (hover:hover){.dwc-mode-item.is-danger:hover{color:var(--dsw-alias-state-error-primary)}}',
      '.dwc-todo-act:disabled{opacity:.45;cursor:not-allowed}',
      '.dwc-todo-done{margin-top:8px;flex:none}',
      '.dwc-todo-done-toggle{display:flex;align-items:center;gap:4px;width:100%;padding:4px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11px;line-height:16px;text-align:left;cursor:pointer}',
      '@media (hover:hover){.dwc-todo-done-toggle:hover{background:var(--dsw-alias-interactive-bg-hover)}}',
      '.dwc-todo-done .dwc-todo-item-title{color:var(--dsw-alias-label-tertiary);text-decoration:line-through}',
      '.dwc-temp{margin-top:8px;flex:none}',
      '.dwc-temp-head{padding:2px 8px 5px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.dwc-todo-empty{display:flex;flex-direction:column;gap:4px;padding:18px 10px;color:var(--dsw-alias-label-tertiary);font-size:11.5px;line-height:17px;text-align:center}',
      '.dwc-todo-error{display:flex;flex-direction:column;gap:8px;padding:12px 10px;color:var(--dsw-alias-state-error-primary);font-size:11.5px;line-height:17px}',
      '.dwc-todo-rail{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 0;border:none;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit}',
      '.dwc-todo-field{display:flex;flex-direction:column;gap:4px}',
      '.dwc-todo-label{font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.dwc-todo-text{width:100%;box-sizing:border-box;padding:7px 9px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;line-height:18px;outline:none}',
      '.dwc-todo-text:focus{border-color:var(--dsw-static-deepseek-400,#679efe)}',
      '.dwc-todo-history{display:flex;flex-direction:column;gap:8px}',
      '.dst-overlay{position:fixed;inset:0;z-index:2147483500;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);padding:24px}',
      // 生成进度条：贴在输入框上方，跟着会话走，切走就不显示。
      '.dwc-tidy-dock{box-sizing:border-box;flex:none;display:flex;align-items:center;gap:8px;margin:0 auto 6px;',
      'width:calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));',
      'max-width:calc(var(--dsh-composer-card-max-width) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));',
      'padding:6px 12px;border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-border-l2);',
      'font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dwc-tidy-spin{--dwc-spin-width:3;--dwc-spin-track-opacity:.35;color:var(--dsw-alias-state-business-primary,#2f6bff)}',
      '.dwc-tidy-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dwc-tidy-cancel{flex:none;font:inherit;font-size:12px;line-height:16px;padding:2px 8px;border-radius:var(--dsw-radius-sm);border:0.5px solid var(--dsw-alias-border-l3);background:none;color:inherit;cursor:pointer}',
      '.dwc-tidy-cancel:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      // 生成完的确认卡片：同一个位置，内容是差异和按钮；不做遮罩，页面照常用。
      '.dwc-tidy-confirm{box-sizing:border-box;flex:none;margin:0 auto 6px;',
      'width:calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));',
      'max-width:calc(var(--dsh-composer-card-max-width) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));',
      'display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:var(--dsw-radius-lg);',
      'background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);',
      'font-size:12.5px;line-height:18px;box-shadow:0 6px 20px rgba(0,0,0,.18)}',
      '.dwc-tidy-confirm-head{display:flex;align-items:center;gap:8px}',
      '.dwc-tidy-confirm-title{flex:1;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dwc-tidy-note{color:var(--dsw-alias-label-tertiary)}',
      '.dwc-tidy-review{display:flex;flex-direction:column;gap:8px;max-height:min(38vh,360px);overflow:auto}',
      '.dwc-tidy-diff{display:flex;flex-direction:column;gap:3px;padding:8px 10px;border-radius:8px;border:0.5px solid var(--dsw-alias-border-l3)}',
      '.dwc-tidy-diff-item{font-size:12px;line-height:18px;overflow-wrap:anywhere}',
      '.dwc-tidy-add{color:var(--dsw-alias-state-success-primary,#3fbf7f)}',
      '.dwc-tidy-del{color:var(--dsw-alias-state-error-primary,#f2555a)}',
      '.dwc-tidy-rows{display:flex;flex-direction:column;gap:6px}',
      '.dwc-tidy-row{display:flex;gap:10px}',
      '.dwc-tidy-key{flex:none;width:56px;color:var(--dsw-alias-label-tertiary)}',
      '.dwc-tidy-val{flex:1;min-width:0;overflow-wrap:anywhere}',
      '.dwc-tidy-list{margin:0;padding-left:16px}',
      '.dwc-tidy-editor{width:100%;min-height:200px;max-height:min(38vh,360px);resize:vertical;box-sizing:border-box;padding:8px 10px;border-radius:8px;',
      'border:0.5px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);color:inherit;font:12px/18px ui-monospace,SFMono-Regular,Menlo,monospace;outline:none}',
      '.dwc-tidy-error{color:var(--dsw-alias-state-error-primary)}',
      '.dwc-tidy-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      // 侧栏会话行上的标记：整理结果待确认。字号跟行里的时间对齐（10px）。
      '.dwc-tidy-badge{display:inline-flex;align-items:center;gap:4px;flex:none;max-width:96px;font-size:10px;line-height:16px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden}',
      '.dwc-tidy-badge-dot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary,#3fbf7f)}',
      '.dwc-tidy-badge-spin{color:var(--dsw-alias-state-business-primary,#2f6bff)}',
      // 空白会话（刚整理完、还没发消息）的接续卡：头部没渲染，靠它在输入框上方露摘要。
      '.dwc-home{box-sizing:border-box;flex:none;margin:0 auto 6px;display:flex;flex-direction:column;gap:6px;padding:10px 12px;',
      'border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-border-l2);',
      'width:calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));',
      'max-width:calc(var(--dsh-composer-card-max-width) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));',
      'font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-primary)}',
      '.dwc-home-head{display:flex;align-items:center;gap:6px;min-width:0}',
      '.dwc-home-title{flex:none;font-weight:600}',
      '.dwc-home-time{flex:1;min-width:0;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.dwc-home-summary{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}',
      '.dwc-home-actions{display:flex;align-items:center;gap:8px}',
      '.dwc-home-open{font:inherit;font-size:12px;line-height:16px;padding:2px 8px;border-radius:var(--dsw-radius-sm);border:0.5px solid var(--dsw-alias-border-l3);background:none;color:inherit;cursor:pointer}',
      '@media (hover:hover){.dwc-home-open:hover{background:var(--dsw-alias-interactive-bg-hover)}}',
      // 普通会话顶部的接续卡：和滚动区平级、占自然高度，不抢滚动区的地盘。
      '.dwc-top{margin:10px auto 0;flex:none}',
      '.dst-panel{width:min(640px,100%);max-height:min(80vh,760px);display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1,#1f1f1f);color:var(--dsw-alias-label-primary,#eaeaea);border:0.5px solid var(--dsw-alias-border-l2,#3a3a3a);border-radius:12px;box-shadow:0 18px 48px rgba(0,0,0,.45);overflow:hidden}',
      '.dst-head{display:flex;align-items:center;gap:8px;padding:14px 16px;border-bottom:0.5px solid var(--dsw-alias-border-l2)}',
      '.dst-title{font-size:14px;font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dst-body{padding:14px 16px;overflow:auto;display:flex;flex-direction:column;gap:10px}',
      '.dst-foot{display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:0.5px solid var(--dsw-alias-border-l2)}',
      '.dst-spacer{flex:1}',
      '.dst-btn{font:inherit;font-size:13px;line-height:20px;padding:6px 12px;border-radius:var(--dsw-radius-sm);border:0.5px solid var(--dsw-alias-border-l3);background:none;color:inherit;cursor:pointer}',
      '.dst-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dst-btn[data-primary="true"]{border-color:var(--dsw-alias-button-primary-fill,#2f6bff);background:var(--dsw-alias-button-primary-fill,#2f6bff);color:var(--dsw-alias-label-primary-foreground,#fff);font-weight:600}',
      '.dst-btn[data-primary="true"]:hover{background:var(--dsw-alias-button-primary-hover,#2456d8);border-color:var(--dsw-alias-button-primary-hover,#2456d8)}',
      '.dst-btn:disabled{opacity:.5;cursor:default}',
      '.dst-note{font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8b8b)}',
      
      '.dst-toast{position:fixed;left:16px;top:16px;z-index:2147483601;padding:8px 12px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,#1f1f1f);border:0.5px solid var(--dsw-alias-border-l2,#3a3a3a);max-width:420px;font-size:12px;line-height:18px;box-shadow:0 8px 24px rgba(0,0,0,.35)}',
    ].join('\n')

    function fill(template, params) {
      if (typeof template !== 'string') return ''
      if (params === undefined) return template
      return template.replace(/\{(\w+)\}/g, function (_, name) {
        return params[name] !== undefined ? String(params[name]) : ''
      })
    }

    function fallbackT(key, params) {
      var lang = typeof document !== 'undefined' && String(document.documentElement.lang || '').indexOf('zh') === 0 ? 'zh' : 'en'
      var dict = STRINGS[lang]
      var template = dict[key] !== undefined ? dict[key] : STRINGS.zh[key]
      return fill(template, params)
    }

    function meta(name) {
      if (typeof document === 'undefined') return ''
      var node = document.querySelector('meta[name="' + name + '"]')
      return node === null ? '' : String(node.getAttribute('content') || '')
    }

    function basePath() {
      return meta(BASE_META) || DEFAULT_BASE
    }

    function withQuery(path, query) {
      var params = []
      for (var key in query) {
        if (!Object.prototype.hasOwnProperty.call(query, key)) continue
        var value = query[key]
        if (value === undefined || value === null || value === '') continue
        params.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)))
      }
      return basePath() + path + '?' + params.join('&')
    }

    function requestJson(path, query, init) {
      var options = Object.assign({ credentials: 'same-origin', cache: 'no-store', headers: {} }, init || {})
      options.headers['X-DSH-Project'] = '1'
      if (options.body !== undefined) options.headers['Content-Type'] = 'application/json'
      return fetch(withQuery(path, query), options).then(function (response) {
        return response.json().catch(function () { return { ok: false, error: 'HTTP ' + response.status } }).then(function (payload) {
          payload = payload || {}
          payload.httpStatus = response.status
          return payload
        })
      })
    }

    function normalizeHeading(value) {
      return String(value)
        .replace(/^\s*#{1,6}\s*/, '')
        .replace(/^\s*(?:\d+\s*[.、)]|[一二三四五六七八九十]+\s*[、.)])\s*/, '')
        .replace(/[：:（）()【】[\]「」『』“”"'`*_~!！?？,，.。;；/\\|-]+/g, '')
        .replace(/\s+/g, '')
        .toLowerCase()
    }

    function hasMeaningfulText(body) {
      var lines = String(body || '').split(/\r?\n/)
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim()
        if (line === '') continue
        if (/^<!--[\s\S]*-->$/.test(line)) continue
        if (/^[-*+>\s]*[^：:]{0,60}[：:]\s*$/.test(line)) continue
        var bare = line
          .replace(/^[-*+>\s]*/, '')
          .replace(/^[（(【[「『]+/, '')
          .replace(/[）)】\]」』]+$/, '')
          .trim()
        if (/^(?:待填|待补充|TODO|TBD)\.?$/i.test(bare)) continue
        return true
      }
      return false
    }

    function hasInjectableText(text) {
      var lines = String(text || '').split(/\r?\n/)
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim()
        if (line === '') continue
        if (/^#{1,6}\s/.test(line)) continue
        if (/^<!--[\s\S]*-->$/.test(line)) continue
        if (/^[-*+>\s]*[^：:]{0,60}[：:]\s*$/.test(line)) continue
        var bare = line
          .replace(/^[-*+>\s]*/, '')
          .replace(/^[（(【[「『]+/, '')
          .replace(/[）)】\]」』]+$/, '')
          .trim()
        if (/^(?:待填|待补充|TODO|TBD)\.?$/i.test(bare)) continue
        return true
      }
      return false
    }

    function analyzeSections(content, guide) {
      var lines = String(content || '').split(/\r?\n/)
      var buckets = {}
      var current = null
      var inFence = false
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i]
        if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
        var heading = !inFence ? /^##\s+(.+?)\s*$/.exec(line) : null
        if (heading !== null) {
          current = normalizeHeading(heading[1])
          buckets[current] = []
          continue
        }
        if (current !== null) buckets[current].push(line)
      }
      return guide.map(function (section) {
        var aliases = section.aliases !== undefined ? section.aliases : [section.title]
        var bodies = []
        for (var a = 0; a < aliases.length; a++) {
          var bucket = buckets[normalizeHeading(aliases[a])]
          if (bucket !== undefined) bodies.push(bucket.join('\n'))
        }
        return {
          key: section.key,
          title: section.title,
          hint: section.hint,
          aliases: aliases,
          filled: hasMeaningfulText(bodies.join('\n')),
        }
      })
    }

    function bytes(text) {
      return text.length
    }

    function basenameOf(path) {
      var parts = String(path || '').split(/[\\/]+/).filter(function (part) { return part !== '' })
      return parts.length === 0 ? '' : parts[parts.length - 1]
    }

    function isAbsolutePath(value) {
      return typeof value === 'string' && (value.charAt(0) === '/' || /^[A-Za-z]:[\\/]/.test(value))
    }

    function Icon(html) {
      return h('span', { className: 'dwc-icon', 'aria-hidden': 'true', dangerouslySetInnerHTML: { __html: html } })
    }

    /** 样式在插件加载时就进 head，头部按钮不会先以浏览器原生 button 出现。 */
    function installStyles(ctx) {
      ctx.effect(function () {
        var element = document.createElement('style')
        element.setAttribute('data-dsh-project', 'styles')
        element.textContent = CSS
        document.head.appendChild(element)
        return function () { element.remove() }
      }, 'dsh-project: styles')
    }

    var PANEL_STATE = { open: false, sessionId: '', cwd: '', closeHandler: null }
    var PANEL_LISTENERS = new Set()

    function panelSet(patch) {
      PANEL_STATE = Object.assign({}, PANEL_STATE, patch)
      PANEL_LISTENERS.forEach(function (listener) { listener() })
    }

    function panelRequestClose() {
      if (PANEL_STATE.open && typeof PANEL_STATE.closeHandler === 'function') {
        PANEL_STATE.closeHandler()
        return
      }
      panelSet({ open: false })
    }

    function panelSubscribe(listener) {
      PANEL_LISTENERS.add(listener)
      return function () { PANEL_LISTENERS.delete(listener) }
    }

    function usePanelState() {
      var state = useState(PANEL_STATE)
      var setState = state[1]
      useEffect(function () {
        return panelSubscribe(function () { setState(PANEL_STATE) })
      }, [])
      return state[0]
    }

    /**
     * 整理进度：生成那一两分钟里，输入框上方显示一行状态。
     * 进度带着 sessionId，切到别的会话就不渲染，回来看得见还在跑。
     */
    var TIDY_PROGRESS = { running: false, sessionId: '', startedAt: 0 }
    var TIDY_PROGRESS_LISTENERS = new Set()
    /** 当前这一次生成的控制柄，dock 上的取消按钮要能找到它。 */
    var TIDY_ACTIVE = null

    function tidyProgressSet(patch) {
      TIDY_PROGRESS = Object.assign({}, TIDY_PROGRESS, patch)
      TIDY_PROGRESS_LISTENERS.forEach(function (listener) { listener() })
    }

    function tidyProgressSubscribe(listener) {
      TIDY_PROGRESS_LISTENERS.add(listener)
      return function () { TIDY_PROGRESS_LISTENERS.delete(listener) }
    }

    function useTidyProgress() {
      var state = useState(TIDY_PROGRESS)
      var setState = state[1]
      useEffect(function () {
        return tidyProgressSubscribe(function () { setState(TIDY_PROGRESS) })
      }, [])
      return state[0]
    }

    /** 开始一次生成；返回的控制柄顶替原来那个弹框。 */
    function tidyBegin(sessionId) {
      var cancelled = false
      var handle = {
        isCancelled: function () { return cancelled },
        finish: function () {
          if (TIDY_ACTIVE === handle) TIDY_ACTIVE = null
          tidyProgressSet({ running: false, sessionId: '' })
        },
        cancel: function () {
          cancelled = true
          handle.finish()
        },
      }
      TIDY_ACTIVE = handle
      tidyProgressSet({ running: true, sessionId: sessionId, startedAt: Date.now() })
      return handle
    }

    function tidyCancel() {
      if (TIDY_ACTIVE !== null) TIDY_ACTIVE.cancel()
    }

    /**
     * 生成完的确认卡片。挂在输入框上方同一个 dock 里，不做遮罩、不抢焦点：
     * 会话还能滚、还能打字，切到别的会话就收起来，切回来还在。
     */
    var TIDY_CONFIRM = {
      open: false,
      sessionId: '',
      status: null,
      previous: null,
      degraded: '',
      compacted: '',
      draft: '',
      editing: false,
      busy: false,
      error: '',
      onConfirm: null,
    }
    var TIDY_CONFIRM_LISTENERS = new Set()

    function tidyConfirmSet(patch) {
      TIDY_CONFIRM = Object.assign({}, TIDY_CONFIRM, patch)
      TIDY_CONFIRM_LISTENERS.forEach(function (listener) { listener() })
    }

    function tidyConfirmSubscribe(listener) {
      TIDY_CONFIRM_LISTENERS.add(listener)
      return function () { TIDY_CONFIRM_LISTENERS.delete(listener) }
    }

    function useTidyConfirm() {
      var state = useState(TIDY_CONFIRM)
      var setState = state[1]
      useEffect(function () {
        return tidyConfirmSubscribe(function () { setState(TIDY_CONFIRM) })
      }, [])
      return state[0]
    }

    /** 收起卡片：取消、提交结束、出错回滚都走这里。 */
    function tidyConfirmClose() {
      tidyConfirmSet({
        open: false,
        sessionId: '',
        status: null,
        previous: null,
        degraded: '',
        compacted: '',
        draft: '',
        editing: false,
        busy: false,
        error: '',
        onConfirm: null,
      })
    }

    /**
     * 输入框上方的生成进度条。只挂在被整理的那条会话上：
     * 切到别的会话什么都不显示，切回来还在跑。
     */
    function TidyProgressDock(props) {
      var t = props.t
      var progress = useTidyProgress()
      var tickState = useState(0)
      var tick = tickState[1]
      // 只在被整理的那条会话里跑秒表：切走停掉，切回来接着算。
      var showing = progress.running && String(progress.sessionId) === String(props.sessionId)
      useEffect(function () {
        if (!showing) return undefined
        var timer = setInterval(function () {
          tick(function (value) { return value + 1 })
        }, 1000)
        return function () { clearInterval(timer) }
      }, [showing])
      if (!showing) return null
      var seconds = Math.max(0, Math.round((Date.now() - progress.startedAt) / 1000))
      var label = t('tidyLoadingElapsed', { s: seconds })
      return h('div', { className: 'dwc-tidy-dock' },
        spinRing({ size: 14, className: 'dwc-tidy-spin' }),
        h('span', { className: 'dwc-tidy-text' }, label),
        h('button', {
          type: 'button',
          className: 'dwc-tidy-cancel',
          onClick: function () { tidyCancel() },
        }, t('tidyCancel')))
    }

    /**
     * 确认卡片：差异、首个版本的完整状态、可编辑 JSON、三个按钮。
     * 只在自己那条会话里出现——人在别的会话时屏幕不被打扰，那条会话的行上
     * 挂一个「整理完成」标记，点进去再确认。
     */
    function TidyConfirmCard(props) {
      var t = props.t
      var state = useTidyConfirm()
      if (!state.open) return null
      if (String(state.sessionId) !== String(props.sessionId)) return null
      var status = state.status || {}
      var review = h('div', { className: 'dwc-tidy-review' },
        tidyDiffView(state.previous, status, t),
        state.previous ? null : tidyStatusView(status, t))
      var notes = []
      if (state.degraded) {
        var degradeKey = state.degraded === 'timeout'
          ? 'tidyDegradedTimeout'
          : (state.degraded === 'fallback' ? 'tidyDegradedFallback' : 'tidyDegradedTruncated')
        var degradeText = t(degradeKey)
        if (typeof state.compacted === 'string' && state.compacted !== '') {
          degradeText += t('tidyCompactSkipped', { reason: state.compacted })
        }
        notes.push(h('div', { className: 'dwc-tidy-note', key: 'degraded' }, degradeText))
      }
      function submit() {
        var value
        try {
          value = JSON.parse(state.draft)
        } catch (error) {
          tidyConfirmSet({
            error: t('tidyInvalidJson', { message: error instanceof Error ? error.message : String(error) }),
          })
          return
        }
        tidyConfirmSet({ busy: true, error: '' })
        if (typeof state.onConfirm === 'function') state.onConfirm(value, tidyConfirmClose)
      }
      return h('div', { className: 'dwc-tidy-confirm' },
        h('div', { className: 'dwc-tidy-confirm-head' },
          h('span', { className: 'dwc-tidy-confirm-title' }, t('tidyTitle')),
          state.busy ? spinRing({ size: 14, className: 'dwc-tidy-spin' }) : null),
        notes,
        state.editing
          ? h('textarea', {
            className: 'dwc-tidy-editor',
            value: state.draft,
            spellCheck: false,
            onChange: function (event) { tidyConfirmSet({ draft: event.target.value, error: '' }) },
          })
          : review,
        state.error ? h('div', { className: 'dwc-tidy-error' }, state.error) : null,
        h('div', { className: 'dwc-tidy-actions' },
          h('button', {
            type: 'button',
            className: 'dwc-btn',
            disabled: state.busy,
            onClick: function () { tidyConfirmSet({ editing: !state.editing, error: '' }) },
          }, state.editing ? t('tidyView') : t('tidyEdit')),
          h('span', { className: 'dwc-spacer' }),
          h('button', {
            type: 'button',
            className: 'dwc-btn',
            disabled: state.busy,
            onClick: function () { tidyConfirmClose() },
          }, t('tidyCancel')),
          h('button', {
            type: 'button',
            className: 'dwc-btn is-primary',
            disabled: state.busy,
            onClick: submit,
          }, t('tidyConfirm'))))
    }

    /**
     * 侧栏会话行上的整理状态：生成中是「整理中」，生成完是「整理完成」。
     * 卡片和进度行都只在被整理的那条会话里出现，人站在别处时靠这一行知道
     * 哪条在跑、哪条等着确认；取消或确认后标记跟着消失。
     */
    function TidySessionBadge(props) {
      var t = props.t
      var state = useTidyConfirm()
      var progress = useTidyProgress()
      var mine = String(props.sessionId)
      if (progress.running && String(progress.sessionId) === mine) {
        return h('span', { className: 'dwc-tidy-badge', title: t('tidyRunningHint') },
          spinRing({ size: 10, className: 'dwc-tidy-badge-spin' }),
          h('span', null, t('tidyRunning')))
      }
      if (!state.open) return null
      if (String(state.sessionId) !== mine) return null
      return h('span', { className: 'dwc-tidy-badge', title: t('tidyDoneHint') },
        h('span', { className: 'dwc-tidy-badge-dot', 'aria-hidden': 'true' }),
        h('span', null, t('tidyDone')))
    }

    /** dock 里的两件东西：正在生成的一行进度，生成完的确认卡片。 */
    function TidyDock(props) {
      return h(React.Fragment, null,
        h(TidyProgressDock, props),
        h(TidyConfirmCard, props))
    }

    /**
     * 读一个会话的状态文件；`sessionId` 为空表示这次不读。
     * 刚切过去的会话可能还没在 Host 上打开：409 时等一下再试，别让卡片空着。
     */
    function useProjectStatus(sessionId, cwd) {
      var statusState = useState(null)
      var status = statusState[0]
      var setStatus = statusState[1]

      useEffect(function () {
        if (typeof sessionId !== 'string' || sessionId === '') {
          setStatus(null)
          return
        }
        var alive = true
        var attempts = 0
        var timer = null
        function load() {
          attempts += 1
          fetch(basePath() + '/status/read', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-DSH-Project': '1' },
            body: JSON.stringify({ sessionId: sessionId }),
          }).then(function (response) {
            return response.json().catch(function () { return {} })
          }).then(function (payload) {
            if (!alive) return
            if (payload !== null && payload !== undefined && payload.ok === true) {
              setStatus(payload.status ? payload.status : null)
              return
            }
            if (attempts < 6 && payload !== null && payload !== undefined && payload.code === 'session/not-live') {
              timer = setTimeout(load, 500)
              return
            }
            setStatus(null)
          }).catch(function () {
            if (alive) setStatus(null)
          })
        }
        load()
        return function () {
          alive = false
          if (timer !== null) clearTimeout(timer)
        }
      }, [sessionId, cwd])

      return status
    }

    /**
     * 主视图当前显示的会话 id。root 槽位拿不到 sessionId，只能从保留计数里认，
     * 和状态面板在 shell.overlay 里的取法一致。
     */
    function activeSessionIdOf(state) {
      var ids = Array.isArray(state.ids) ? state.ids : []
      for (var index = 0; index < ids.length; index++) {
        var row = state.byId[ids[index]]
        if (row === undefined || row === null) continue
        var retained = row.retainedBy
        if (retained === undefined || retained === null) continue
        if (typeof retained.mainView === 'number' && retained.mainView > 0) return ids[index]
      }
      return ''
    }

    /**
     * 会话还没发过对话消息。整理补的那对空回合不带消息，`lastPromptAt` 仍是空，
     * 所以刚整理出来的会话认成「刚接上」；发过一句就不是了。
     * 投影没到（值是 undefined）时不下结论，宁可不显示。
     */
    function isFreshSession(row) {
      if (row.blank === true || row.running === true) return false
      var values = row.projectionValues
      var meta = values === undefined || values === null ? undefined : values.sessionListMetadata
      if (meta === undefined || meta === null) return false
      return meta.lastPromptAt === null || meta.lastPromptAt === undefined
    }

    /** 接续卡：上次整理的时间、上一轮摘要、打开状态面板的入口。 */
    function StatusContinuationCard(props) {
      var t = props.t
      var status = props.status
      var summary = typeof status.summary === 'string' ? status.summary : ''
      var goal = typeof status.goal === 'string' ? status.goal : ''
      var current = typeof status.state === 'string' ? status.state : ''
      if (summary === '' && goal === '' && current === '') return null
      var updatedAt = typeof status.updatedAt === 'string' ? status.updatedAt : ''
      return h('div', { className: props.className },
        h('div', { className: 'dwc-home-head' },
          Icon(ICON_CONTEXT),
          h('span', { className: 'dwc-home-title' }, t('homeStatusTitle')),
          updatedAt === '' ? null : h('span', { className: 'dwc-home-time' },
            t('statusUpdated', { time: new Date(updatedAt).toLocaleString() }))),
        summary === ''
          ? (goal === '' ? null : h('div', { className: 'dwc-home-summary' }, goal))
          : h('div', { className: 'dwc-home-summary', title: summary }, summary),
        h('div', { className: 'dwc-home-actions' },
          h('button', {
            type: 'button',
            className: 'dwc-home-open',
            onClick: props.onOpen,
          }, t('homeStatusOpen'))))
    }

    /**
     * 会话还是空白草稿（hero）时的兜底：hero 不渲染头部，状态按钮和面板都够不着，
     * 所以在输入框上方摆接续卡。补回合边界失败、会话退回 hero 时就靠这一张。
     */
    function HomeStatusCard(props) {
      var sessionId = props.sessionId
      var session = props.session
      var blank = session !== undefined && session !== null && session.blank === true
      var readSessions = typeof props.useSessions === 'function'
        ? props.useSessions
        : function () { return undefined }
      var cwd = readSessions(function (state) {
        var row = state.byId[String(sessionId)]
        return row === undefined ? '' : (row.cwd || '')
      }) || ''
      var status = useProjectStatus(blank ? sessionId : undefined, cwd)
      if (!blank || status === null) return null
      return h(StatusContinuationCard, {
        t: props.t,
        status: status,
        className: 'dwc-home',
        onOpen: function () { panelSet({ open: true, sessionId: sessionId, cwd: cwd }) },
      })
    }

    /**
     * 整理完直接进的是一个普通会话：头部有了，对话却是空的，顶部看不到上一轮停在哪。
     * 在对话区顶部摆一张接续卡（对话区第一个流式位置，不进滚动内容），
     * 发出第一条消息后自己撤掉，对话保持干净。
     *
     * 为什么走 hero.frame 而不是会话内的 dock：dock 在输入框上方，会话态下贴着屏幕底部，
     * 用户看的是顶部；这一层包住滚动区，能当对话区顶部的横幅，且用 display:contents
     * 的兄弟节点插进去，不破坏滚动区本身的 flex 布局。
     */
    function ContinueStrip(props) {
      var readSessions = typeof props.useSessions === 'function'
        ? props.useSessions
        : function () { return undefined }
      var sessionId = readSessions(activeSessionIdOf) || ''
      var cwd = readSessions(function (state) {
        var row = state.byId[sessionId]
        return row === undefined ? '' : (row.cwd || '')
      }) || ''
      var fresh = readSessions(function (state) {
        var row = state.byId[sessionId]
        return row === undefined || row === null ? false : isFreshSession(row)
      }) === true
      var status = useProjectStatus(props.hero === true || !fresh ? undefined : sessionId, cwd)
      var strip = props.hero === true || !fresh || status === null
        ? null
        : h(StatusContinuationCard, {
            t: props.t,
            status: status,
            className: 'dwc-home dwc-top',
            onOpen: function () { panelSet({ open: true, sessionId: sessionId, cwd: cwd }) },
          })
      if (strip === null) return props.children
      return h(React.Fragment, null, strip, props.children)
    }

    var TODO_STATE = { mode: false, todos: [], cwd: '', loaded: false, loading: false, error: '', doneOpen: false, headerMenu: false }
    var TODO_LISTENERS = new Set()
    var TODO_MOUNT = { on: null, off: null }

    function todoSet(patch) {
      TODO_STATE = Object.assign({}, TODO_STATE, patch)
      TODO_LISTENERS.forEach(function (listener) { listener() })
    }

    function todoSubscribe(listener) {
      TODO_LISTENERS.add(listener)
      return function () { TODO_LISTENERS.delete(listener) }
    }

    function useTodoState() {
      var state = useState(TODO_STATE)
      var setState = state[1]
      useEffect(function () {
        return todoSubscribe(function () { setState(TODO_STATE) })
      }, [])
      return state[0]
    }

    function todoRequest(path, body) {
      return tidyRequest(basePath() + path, body)
    }

    function todoLoad() {
      todoSet({ loading: true, error: '' })
      return todoRequest('/todos/list', {}).then(function (result) {
        if (result.ok) {
          var todos = result.data && Array.isArray(result.data.todos) ? result.data.todos : []
          // 共用目录跟着列表回来，客户端靠它认出没绑待办的临时会话。
          // 老 Host 不返回 cwd 时用待办记录里的 cwd；都拿不到就沿用上一次的，
          // 别把已经认出来的临时组又清空。
          var fromHost = result.data && typeof result.data.cwd === 'string' ? result.data.cwd : ''
          var fromTodo = ''
          for (var ti = 0; ti < todos.length; ti++) {
            if (typeof todos[ti].cwd === 'string' && todos[ti].cwd !== '') {
              fromTodo = todos[ti].cwd
              break
            }
          }
          var cwd = fromHost !== '' ? fromHost : (fromTodo !== '' ? fromTodo : TODO_STATE.cwd)
          todoSet({ loading: false, todos: todos, cwd: cwd, loaded: true })
          return todos
        }
        todoSet({ loading: false, error: tidyMessage(result, fallbackT), loaded: true })
        return []
      }).catch(function (error) {
        todoSet({ loading: false, error: error instanceof Error ? error.message : String(error), loaded: true })
        return []
      })
    }

    /**
     * 开关待办模式：先挂/卸侧栏浏览器，成功了再换状态。
     * 挂载失败（比如插槽被别的插件占了）就整件事当没发生，不留一个
     * 「开关显示已打开、侧栏还是工作区」的假状态。
     */
    function todoModeSet(on) {
      var next = Boolean(on)
      if (TODO_STATE.mode === next) return
      try {
        if (next) {
          if (typeof TODO_MOUNT.on === 'function' && TODO_MOUNT.on() === false) return
        } else if (typeof TODO_MOUNT.off === 'function') {
          TODO_MOUNT.off()
        }
      } catch (error) {
        console.warn('[dsh-project] todo mode mount failed', error)
        return
      }
      todoSet({ mode: next })
      try { window.localStorage.setItem('dsh-project:todo-mode', next ? '1' : '0') } catch { /* 隐私模式 */ }
      if (next) void todoLoad()
    }

    /** 会话 id → 待办记录；没有就返回 null。 */
    function todoForSession(todos, sessionId) {
      if (!Array.isArray(todos) || sessionId === undefined) return null
      for (var i = 0; i < todos.length; i++) {
        if (String(todos[i].sessionId) === String(sessionId)) return todos[i]
      }
      return null
    }

    /** 缩略时间：今天只给时分，今年给月日，跨年才带年份。 */
    function shortTime(value) {
      var date = new Date(value)
      if (isNaN(date.getTime())) return String(value || '')
      var pad = function (n) { return n < 10 ? '0' + n : String(n) }
      var now = new Date()
      var time = pad(date.getHours()) + ':' + pad(date.getMinutes())
      if (date.getFullYear() !== now.getFullYear()) return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
      if (date.getMonth() !== now.getMonth() || date.getDate() !== now.getDate()) return pad(date.getMonth() + 1) + '-' + pad(date.getDate())
      return time
    }

    /**
     * 视图菜单。侧栏 header 有 overflow:hidden，菜单不能挂在按钮下面，
     * 只能按按钮位置挂到 body 上；和整理弹框一样走纯 DOM。
     */
    function todoModeMenuOpen(anchor, t, onPick) {
      var current = TODO_STATE.mode
      var rect = anchor.getBoundingClientRect()
      var width = 150
      var menu = document.createElement('div')
      menu.className = 'dwc-mode-menu'
      menu.setAttribute('role', 'menu')
      menu.style.minWidth = width + 'px'
      menu.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + 'px'
      menu.style.top = (rect.bottom + 4) + 'px'
      var closed = false
      function close() {
        if (closed) return
        closed = true
        window.removeEventListener('keydown', onKey, true)
        window.removeEventListener('pointerdown', onOutside, true)
        window.removeEventListener('resize', close)
        if (menu.parentNode) menu.parentNode.removeChild(menu)
      }
      function onKey(event) {
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        }
      }
      function onOutside(event) {
        if (!menu.contains(event.target)) close()
      }
      var entries = [
        { mode: false, label: t('todoWorkspace') },
        { mode: true, label: t('todoMode') },
      ]
      entries.forEach(function (entry) {
        var item = document.createElement('button')
        item.type = 'button'
        item.className = 'dwc-mode-item' + (entry.mode === current ? ' is-active' : '')
        item.setAttribute('role', 'menuitemradio')
        item.setAttribute('aria-checked', entry.mode === current ? 'true' : 'false')
        var label = document.createElement('span')
        label.textContent = entry.label
        item.appendChild(label)
        if (entry.mode === current) {
          var check = document.createElement('span')
          check.className = 'dwc-mode-check'
          check.textContent = '✓'
          item.appendChild(check)
        }
        item.addEventListener('click', function () {
          close()
          onPick(entry.mode)
        })
        menu.appendChild(item)
      })
      document.body.appendChild(menu)
      window.addEventListener('keydown', onKey, true)
      window.addEventListener('pointerdown', onOutside, true)
      window.addEventListener('resize', close)
    }

    /** 当前打开的行菜单；同一时刻只留一个。 */
    var TODO_ITEM_MENU = null

    /**
     * 待办行的操作菜单：整理 / 编辑 / 关闭 / 删除都收进 ⋯ 里。
     * 侧栏同样裁剪溢出，菜单挂 body；下方放不下就往上翻，点外面、
     * 滚动或 Esc 都收起。再点同一个触发器就是关。
     */
    function todoItemMenuOpen(anchor, entries) {
      var sameAnchor = TODO_ITEM_MENU !== null && TODO_ITEM_MENU.anchor === anchor
      todoItemMenuClose()
      if (sameAnchor || entries.length === 0) return
      var rect = anchor.getBoundingClientRect()
      var width = 132
      var height = entries.length * 29 + 8
      var left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
      var top = rect.bottom + 4
      if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 4)
      var menu = document.createElement('div')
      menu.className = 'dwc-mode-menu'
      menu.setAttribute('role', 'menu')
      menu.style.minWidth = width + 'px'
      menu.style.left = left + 'px'
      menu.style.top = top + 'px'
      var handle = { anchor: anchor }
      TODO_ITEM_MENU = handle
      anchor.classList.add('is-open')
      function close() {
        if (menu.parentNode) menu.parentNode.removeChild(menu)
        window.removeEventListener('keydown', onKey, true)
        window.removeEventListener('pointerdown', onOutside, true)
        window.removeEventListener('resize', close)
        window.removeEventListener('scroll', close, true)
        anchor.classList.remove('is-open')
        if (TODO_ITEM_MENU === handle) TODO_ITEM_MENU = null
      }
      handle.close = close
      function onKey(event) {
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        }
      }
      function onOutside(event) {
        // 点触发器本身交给它的 click 处理，避免先关再开的闪烁。
        if (anchor.contains(event.target)) return
        if (!menu.contains(event.target)) close()
      }
      entries.forEach(function (entry) {
        var item = document.createElement('button')
        item.type = 'button'
        item.className = 'dwc-mode-item' + (entry.danger ? ' is-danger' : '')
        item.setAttribute('role', 'menuitem')
        var label = document.createElement('span')
        label.textContent = entry.label
        item.appendChild(label)
        item.addEventListener('click', function () {
          close()
          entry.run()
        })
        menu.appendChild(item)
      })
      document.body.appendChild(menu)
      window.addEventListener('keydown', onKey, true)
      window.addEventListener('pointerdown', onOutside, true)
      window.addEventListener('resize', close)
      window.addEventListener('scroll', close, true)
    }

    function todoItemMenuClose() {
      if (TODO_ITEM_MENU === null) return
      TODO_ITEM_MENU.close()
    }

    /** 行的操作项：按状态裁掉不可用的，删除始终排最后。 */
    function todoRowActions(todo, t, services, refresh, hasSession, done) {
      var entries = []
      if (!done && hasSession) {
        entries.push({ label: t('todoTidy'), run: function () { runTodoTidy(todo, t, refresh, services) } })
      }
      entries.push({ label: t('todoEdit'), run: function () { todoEditDialog(todo, t, services, refresh) } })
      if (!done) {
        entries.push({ label: t('todoClose'), run: function () { todoCloseDialog(todo, t, services, refresh) } })
      }
      entries.push({ label: t('todoDelete'), danger: true, run: function () { todoDeleteDialog(todo, t, services, refresh) } })
      return entries
    }

    /** 侧栏标题本身：点「工作区 / 待办」开菜单，不再多一个 View 控件。 */
    function ViewLabel(props) {
      var t = props.t
      var wide = props.wide !== false
      useEffect(function () {
        todoSet({ headerMenu: true })
        return function () { todoSet({ headerMenu: false }) }
      }, [])
      return h('button', {
        type: 'button',
        className: 'dwc-view-label' + (wide ? '' : ' is-rail'),
        title: t('todoSwitch'),
        'aria-label': t('todoSwitch'),
        'aria-haspopup': 'menu',
        onClick: function (event) {
          event.stopPropagation()
          todoModeMenuOpen(event.currentTarget, t, function (next) {
            if (next !== TODO_STATE.mode) todoModeSet(next)
          })
        },
      }, h('span', { className: 'dwc-view-label-text' }, props.text), Icon(ICON_CHEVRON))
    }

    /** 折叠成图标条时的视图开关；宽态由标题本身承担，这里不重复渲染。 */
    function TodoModeMenu(props) {
      var t = props.t
      var wide = props.wide !== false
      useEffect(function () {
        if (wide) return undefined
        todoSet({ headerMenu: true })
        return function () { todoSet({ headerMenu: false }) }
      }, [wide])
      if (wide) return null
      return h('button', {
        type: 'button',
        className: 'dwc-mode-trigger is-rail',
        title: t('todoSwitch'),
        'aria-label': t('todoSwitch'),
        'aria-haspopup': 'menu',
        onClick: function (event) {
          event.stopPropagation()
          todoModeMenuOpen(event.currentTarget, t, function (next) {
            if (next !== TODO_STATE.mode) todoModeSet(next)
          })
        },
      }, Icon(ICON_TODO))
    }

    function TodoToggle(props) {
      var state = useTodoState()
      var t = props.t
      // header 下拉已经在了就不再占底部位置
      if (state.headerMenu) return null
      var active = state.mode
      var count = 0
      for (var i = 0; i < state.todos.length; i++) {
        if (state.todos[i].status !== 'done') count++
      }
      return h('button', {
        type: 'button',
        className: 'dwc-todo-toggle' + (active ? ' is-active' : ''),
        title: t('todoModeHint'),
        'aria-pressed': active ? 'true' : 'false',
        onClick: function () { todoModeSet(!active) },
      },
      Icon(ICON_TODO),
      props.wide === false ? null : h('span', { className: 'dwc-name' }, t('todoMode')),
      count > 0 ? h('span', { className: 'dwc-todo-count' }, String(count)) : null)
    }

    /**
     * 会话实时状态换算成行内徽标：待办行和「临时」行共用同一套。
     * 优先级跟 dsh 侧栏会话行一致：待处理 > 运行中 > 刚结束 > 空闲。
     * 拿不到状态钩子（老版本 dsh）时 live 是 undefined，返回 null，别把行错标成空闲。
     */
    function liveStatusBadge(live, t) {
      if (live === undefined || live === null) return null
      var kind = live.kind
      if (kind === 'approval') return { tone: 'warning', label: t('todoStatusApproval') }
      if (kind === 'plan-review') return { tone: 'warning', label: t('todoStatusReview') }
      if (kind === 'question') return { tone: 'warning', label: t('todoStatusAnswer') }
      if (live.running === true) return { tone: 'ongoing', label: t('todoStatusWorking') }
      if (live.finished === true) return { tone: 'done', label: t('todoStatusFinished') }
      return { tone: 'idle', label: t('todoStatusIdle') }
    }

    /** 徽标节点：运行中画旋转环，其余画状态点；文案同时给 title 和读屏。 */
    function statusBadgeEl(badge) {
      if (badge === null) return null
      return h('span', {
        className: 'dwc-todo-status is-' + badge.tone,
        title: badge.hint || badge.label,
      },
      badge.tone === 'ongoing'
        ? h('span', { className: 'dwc-todo-status-icon', 'aria-hidden': 'true' }, spinRing({ size: 12, className: badge.spinClass }))
        : h('span', { className: 'dwc-todo-dot', 'aria-hidden': 'true' }),
      h('span', null, badge.label))
    }

    function todoRow(todo, t, listed, services, refresh, done, lastActive, statusOf, currentId, pendingTidy, runningTidy) {
      var hasSession = typeof listed === 'function' && listed(todo.sessionId)
      var isCurrent = typeof currentId === 'string' && currentId !== '' && todo.sessionId === currentId
      var title = todo.title || '未命名待办'
      var stateText = done ? '' : (todo.state || todo.goal || '')
      // 正在整理这条会话：别的会话看不到那行进度，靠这里知道它在跑。
      var runningTidyNow = !done && typeof runningTidy === 'function' && runningTidy(todo.sessionId) === true
      // 整理结果待确认时优先报这个：那是唯一等人动手的事。
      var pending = !done && hasSession && typeof pendingTidy === 'function' && pendingTidy(todo.sessionId) === true
      // 状态优先级跟 dsh 侧栏会话行一致：待处理 > 运行中 > 刚结束 > 空闲。
      // 拿不到状态钩子（老版本 dsh）就不画，别把所有待办都标成空闲。
      var badge = null
      var live = typeof statusOf === 'function' ? statusOf(todo.sessionId) : undefined
      if (runningTidyNow) {
        badge = { tone: 'ongoing', label: t('tidyRunning'), hint: t('tidyRunningHint'), spinClass: 'dwc-tidy-badge-spin' }
      } else if (pending) {
        badge = { tone: 'review', label: t('tidyDone'), hint: t('tidyDoneHint') }
      } else if (!done && hasSession) {
        badge = liveStatusBadge(live, t)
      }
      var meta = []
      if (Array.isArray(todo.scope) && todo.scope.length > 0) {
        meta.push(t(todo.scope.length === 1 ? 'todoScopeOne' : 'todoScopeCount', { n: todo.scope.length }))
      }
      // 显示当前会话的最后活动时间，拿不到才退回记录上的更新时间。
      var active = typeof lastActive === 'function' ? lastActive(todo.sessionId) : undefined
      if (active !== undefined) meta.push(t('todoLastActive', { time: shortTime(active) }))
      else if (todo.updatedAt) meta.push(t('todoUpdated', { time: shortTime(todo.updatedAt) }))
      var openSession = function () {
        if (!hasSession) return
        var live = typeof services === 'function' ? services() : {}
        try {
          if (live.navigation && typeof live.navigation.openSession === 'function') live.navigation.openSession(todo.sessionId)
        } catch (error) {
          console.warn('[dsh-project] todo open failed', error)
        }
      }
      return h('div', {
        className: 'dwc-todo-item' + (isCurrent ? ' is-current' : '') + (hasSession ? ' is-clickable' : ''),
        key: todo.id,
        onClick: openSession,
      },
        h('div', { className: 'dwc-todo-item-top' },
          h('button', { type: 'button', className: 'dwc-todo-item-title', title: title, onClick: function (event) { event.stopPropagation(); openSession() } }, title),
          h('button', {
            type: 'button',
            className: 'dwc-todo-more',
            title: t('todoMore'),
            'aria-label': t('todoMore'),
            'aria-haspopup': 'menu',
            onClick: function (event) {
              event.stopPropagation()
              todoItemMenuOpen(event.currentTarget, todoRowActions(todo, t, services, refresh, hasSession, done))
            },
          }, Icon(ICON_MORE))),
        stateText !== '' ? h('div', { className: 'dwc-todo-item-state' }, stateText) : null,
        !done && !hasSession ? h('div', { className: 'dwc-todo-item-state is-missing' },
          t('todoSessionMissing'),
          h('button', {
            type: 'button',
            className: 'dwc-todo-act',
            onClick: function (event) { event.stopPropagation(); todoReopen(todo, t, services, refresh) },
          }, t('todoReopen'))) : null,
        h('div', { className: 'dwc-todo-item-meta' },
          statusBadgeEl(badge),
          meta.map(function (text, index) { return h('span', { key: index }, text) })))
    }

    function TodoBrowser(props) {
      var state = useTodoState()
      var t = props.t
      var services = props.services
      var readSessions = typeof props.useSessions === 'function'
        ? props.useSessions
        : function () { return '' }
      var joined = readSessions(function (snapshot) {
        return snapshot !== undefined && Array.isArray(snapshot.ids) ? snapshot.ids.join('|') : ''
      }) || ''
      var listed = function (id) {
        return id !== undefined && id !== null && ('|' + joined + '|').indexOf('|' + String(id) + '|') >= 0
      }
      // 会话列表里带着每条会话的最后活动时间，待办卡片直接用它。
      var activity = readSessions(function (snapshot) {
        var byId = snapshot !== undefined && snapshot !== null ? snapshot.byId : undefined
        if (byId === undefined || byId === null) return ''
        var parts = []
        for (var key in byId) {
          if (!Object.prototype.hasOwnProperty.call(byId, key)) continue
          var row = byId[key]
          if (row === undefined || row === null) continue
          parts.push(key + '\u0001' + (typeof row.updatedAt === 'number' ? row.updatedAt : 0))
        }
        return parts.join('\u0002')
      }) || ''
      var activeAt = {}
      if (activity !== '') {
        var entries = activity.split('\u0002')
        for (var e = 0; e < entries.length; e++) {
          var pair = entries[e].split('\u0001')
          var at = Number(pair[1])
          if (pair[0] !== '' && at > 0) activeAt[pair[0]] = at
        }
      }
      var lastActive = function (id) {
        if (id === undefined || id === null) return undefined
        return activeAt[String(id)]
      }
      // 会话的实时状态：useSessionStatus 是槽位自带的标准钩子，和侧栏会话行的圆点同源。
      var readStatus = typeof props.useSessionStatus === 'function'
        ? props.useSessionStatus
        : function (selector) { return selector(undefined) }
      var statusKey = readStatus(function (snapshot) {
        if (snapshot === undefined || snapshot === null || typeof snapshot.forEach !== 'function') return ''
        var parts = []
        snapshot.forEach(function (row, id) {
          if (row === undefined || row === null) return
          var kind = row.pendingInteraction === undefined || row.pendingInteraction === null
            ? ''
            : String(row.pendingInteraction.kind || '')
          parts.push(String(id)
            + '\u0001' + (row.running === true ? '1' : (row.running === false ? '0' : ''))
            + '\u0001' + kind
            + '\u0001' + (row.completionUnread === true ? '1' : '0'))
        })
        return parts.join('\u0002')
      }) || ''
      var statusAt = {}
      if (statusKey !== '') {
        var statusEntries = statusKey.split('\u0002')
        for (var si = 0; si < statusEntries.length; si++) {
          var statusFields = statusEntries[si].split('\u0001')
          statusAt[statusFields[0]] = {
            running: statusFields[1] === '1' ? true : (statusFields[1] === '0' ? false : undefined),
            kind: statusFields[2] || '',
            finished: statusFields[3] === '1',
          }
        }
      }
      // 主视图里打开的会话：侧栏靠 retainedBy.mainView 标选中，这里用它标出对应的待办。
      var currentId = readSessions(function (snapshot) {
        var byId = snapshot !== undefined && snapshot !== null ? snapshot.byId : undefined
        if (byId === undefined || byId === null) return ''
        for (var key in byId) {
          if (!Object.prototype.hasOwnProperty.call(byId, key)) continue
          var row = byId[key]
          if (row === undefined || row === null) continue
          var retained = row.retainedBy
          if (retained !== undefined && retained !== null && Number(retained.mainView) > 0) return String(key)
        }
        return ''
      }) || ''
      var hasStatusHook = typeof props.useSessionStatus === 'function'
      var statusOf = function (id) {
        if (!hasStatusHook || id === undefined || id === null) return undefined
        return statusAt[String(id)]
      }
      // 归档的会话不上墙：工作区浏览器也是这么挡的，点进去会被拒。
      var readWorkspaces = typeof props.useWorkspaces === 'function'
        ? props.useWorkspaces
        : function () { return '' }
      var archivedKey = readWorkspaces(function (snapshot) {
        if (snapshot === undefined || snapshot === null || !Array.isArray(snapshot.archivedSessionIds)) return ''
        return snapshot.archivedSessionIds.join('|')
      }) || ''
      // 临时会话的料：没绑待办、cwd 是待办共用目录的那些。列表还没到 ready 就先不给，
      // 免得空态和「临时」组来回闪。标题用 durable title：displayTitle 在空白会话上
      // 会回退成目录名（work），拿它当会话名会显示成 "work"。
      var sessionFacts = readSessions(function (snapshot) {
        if (snapshot === undefined || snapshot === null || snapshot.phase !== 'ready') return ''
        var ids = Array.isArray(snapshot.ids) ? snapshot.ids : undefined
        var byId = snapshot.byId
        if (ids === undefined || byId === undefined || byId === null) return ''
        var facts = []
        for (var i = 0; i < ids.length; i++) {
          var row = byId[ids[i]]
          if (row === undefined || row === null) continue
          // 子代理会话也开在同一个 cwd，但它们不是用户建的临时会话，别混进来。
          if (row.origin === 'subagent') continue
          facts.push({
            id: String(ids[i]),
            cwd: typeof row.cwd === 'string' ? row.cwd : '',
            title: typeof row.title === 'string' ? row.title : '',
            updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
          })
        }
        return JSON.stringify(facts)
      }) || ''
      useEffect(function () { void todoLoad() }, [])
      if (props.wide === false) {
        var count = 0
        for (var n = 0; n < state.todos.length; n++) {
          if (state.todos[n].status !== 'done') count++
        }
        return h('button', {
          type: 'button',
          className: 'dwc-todo-rail',
          title: t('todoModeHint'),
          onClick: function () { if (typeof props.expandSidebar === 'function') props.expandSidebar() },
        }, Icon(ICON_TODO), count > 0 ? h('span', { className: 'dwc-todo-count' }, String(count)) : null)
      }
      var open = []
      var done = []
      for (var i = 0; i < state.todos.length; i++) {
        if (state.todos[i].status === 'done') done.push(state.todos[i])
        else open.push(state.todos[i])
      }
      // 整理结果待确认：卡片只在它那条会话的输入框上方，列表里先标出来。
      var tidyConfirm = useTidyConfirm()
      var pendingTidy = function (id) {
        return tidyConfirm.open && String(tidyConfirm.sessionId) === String(id)
      }
      // 正在生成的那条也要在卡片上看得出来：进那条会话才能看到进度行。
      var tidyProgress = useTidyProgress()
      var runningTidy = function (id) {
        return tidyProgress.running && String(tidyProgress.sessionId) === String(id)
      }
      // 活跃 = 正在跑，或者在等人动手（授权/计划确认/回答，以及插件的整理确认）。
      // 列表是给人看「现在在干什么」的，活跃的必须压在空闲上面，不能沉到底下。
      var isActiveSession = function (id) {
        if (typeof statusOf !== 'function' || id === undefined || id === null) return false
        var live = statusOf(id)
        return live !== undefined && (live.running === true || live.kind !== '')
      }
      var isActiveTodo = function (todo) {
        if (runningTidy(todo.sessionId) || pendingTidy(todo.sessionId)) return true
        return isActiveSession(todo.sessionId)
      }
      // 活跃优先，同一档里再按会话最后活跃时间倒序；会话已经不在列表里（删了、
      // 归档了）就拿记录上的更新时间兜底。host 那边按记录 updatedAt 排，只有整理
      // 落盘时才变，看着会像「按最后一个会话结束时间」排。
      var activityTimeOf = function (todo) {
        var at = lastActive(todo.sessionId)
        if (at !== undefined) return at
        var recorded = Date.parse(typeof todo.updatedAt === 'string' ? todo.updatedAt : '')
        return Number.isFinite(recorded) ? recorded : 0
      }
      open.sort(function (left, right) {
        var rank = (isActiveTodo(right) ? 1 : 0) - (isActiveTodo(left) ? 1 : 0)
        if (rank !== 0) return rank
        return activityTimeOf(right) - activityTimeOf(left)
      })
      // 没绑待办、又开在共用目录里的会话就是临时会话。单独列一组，切到别的
      // 待办之后还能从这里点回去，不用绕到「工作区」视图。
      var tempRows = []
      if (state.loaded && typeof state.cwd === 'string' && state.cwd !== '' && sessionFacts !== '') {
        try {
          var facts = JSON.parse(sessionFacts)
          for (var fi = 0; fi < facts.length; fi++) {
            var fact = facts[fi]
            if (fact.id === '' || fact.cwd !== state.cwd) continue
            if (archivedKey !== '' && ('|' + archivedKey + '|').indexOf('|' + fact.id + '|') >= 0) continue
            if (todoForSession(state.todos, fact.id) !== null) continue
            tempRows.push(fact)
          }
        } catch (error) {
          console.warn('[dsh-project] temp session parse failed', error)
        }
        // 跟待办行一个规矩：跑着的和等人处理的排前面，同一档里按最后活跃时间。
        tempRows.sort(function (left, right) {
          var rank = (isActiveSession(right.id) ? 1 : 0) - (isActiveSession(left.id) ? 1 : 0)
          if (rank !== 0) return rank
          return right.updatedAt - left.updatedAt
        })
      }
      var openTempSession = function (id) {
        var live = typeof services === 'function' ? services() : {}
        try {
          if (live.navigation && typeof live.navigation.openSession === 'function') live.navigation.openSession(id)
        } catch (error) {
          console.warn('[dsh-project] temp session open failed', error)
        }
      }
      // 删完临时会话刷一次会话列表，行跟着消失。
      var refreshSessions = function () {
        var live = typeof services === 'function' ? services() : {}
        if (live.sessions && typeof live.sessions.refresh === 'function') void live.sessions.refresh()
      }
      var refresh = function () { void todoLoad() }
      // 建临时会话时按钮置灰：不挡着就会连点出两条空会话。
      var quickBusyState = useState(false)
      var quickBusy = quickBusyState[0]
      var setQuickBusy = quickBusyState[1]
      return h('div', { className: 'dwc-todo-browser' },
        h('div', { className: 'dwc-todo-head' },
          // 待办模式的标题同样是下拉：点「待办 ⌄」切回工作区。
          h('h2', { className: 'dwc-todo-head-title' },
            h(ViewLabel, { t: t, text: t('todoMode') })),
          h('button', { type: 'button', className: 'dwc-todo-act', title: t('todoRefresh'), onClick: refresh }, Icon(ICON_REFRESH)),
          // 临时会话：不填标题和范围，直接在共用目录里开一条空会话。
          h('button', {
            type: 'button',
            className: 'dwc-todo-act',
            title: t(quickBusy ? 'todoCreating' : 'todoQuickTitle'),
            'aria-label': t(quickBusy ? 'todoCreating' : 'todoQuickTitle'),
            'aria-busy': quickBusy ? 'true' : 'false',
            disabled: quickBusy,
            onClick: function () { todoQuickSession(t, services, setQuickBusy) },
          }, quickBusy ? spinRing({ size: 14 }) : Icon(ICON_NEW_CHAT)),
          h('button', {
            type: 'button',
            className: 'dwc-todo-act',
            title: t('todoNewTitle'),
            'aria-label': t('todoNewTitle'),
            onClick: function () { todoCreateDialog(t, services, refresh) },
          }, Icon(ICON_ADD))),
        state.error !== '' ? h('div', { className: 'dwc-todo-error' },
          state.error,
          h('button', { type: 'button', className: 'dwc-todo-act', onClick: refresh }, t('todoRetry'))) : null,
        open.length === 0 && tempRows.length === 0 && !state.loading ? h('div', { className: 'dwc-todo-empty' },
          h('div', null, t('todoEmpty')),
          h('div', null, t('todoEmptyHint'))) : null,
        h('div', { className: 'dwc-todo-list' }, open.map(function (todo) {
          return todoRow(todo, t, listed, services, refresh, false, lastActive, statusOf, currentId, pendingTidy, runningTidy)
        })),
        tempRows.length > 0 ? h('div', { className: 'dwc-temp' },
          h('div', { className: 'dwc-temp-head' }, t('todoTemp', { n: tempRows.length })),
          h('div', { className: 'dwc-todo-list' }, tempRows.map(function (row) {
            var title = row.title !== '' ? row.title : t('todoTempUntitled')
            var isCurrent = currentId !== '' && String(currentId) === String(row.id)
            // 临时会话也是会话：跑没跑、在等授权还是等回答，行里得跟待办行一样说得出来。
            var badge = liveStatusBadge(typeof statusOf === 'function' ? statusOf(row.id) : undefined, t)
            return h('div', {
              className: 'dwc-todo-item is-clickable' + (isCurrent ? ' is-current' : ''),
              key: row.id,
              onClick: function () { openTempSession(row.id) },
            },
              h('div', { className: 'dwc-todo-item-top' },
                h('span', { className: 'dwc-todo-item-title', title: title }, title),
                h('button', {
                  type: 'button',
                  className: 'dwc-todo-more',
                  title: t('todoTempDeleteTitle'),
                  'aria-label': t('todoTempDeleteTitle'),
                  onClick: function (event) {
                    event.stopPropagation()
                    tempDeleteDialog(row.id, title, t, refreshSessions)
                  },
                }, Icon(ICON_CLOSE))),
              badge !== null || row.updatedAt > 0 ? h('div', { className: 'dwc-todo-item-meta' },
                statusBadgeEl(badge),
                row.updatedAt > 0 ? h('span', null, t('todoLastActive', { time: shortTime(row.updatedAt) })) : null) : null)
          }))) : null,
        done.length > 0 ? h('div', { className: 'dwc-todo-done' },
          h('button', { type: 'button', className: 'dwc-todo-done-toggle', onClick: function () { todoSet({ doneOpen: !TODO_STATE.doneOpen }) } }, t('todoDoneCount', { n: done.length })),
          TODO_STATE.doneOpen ? h('div', { className: 'dwc-todo-list' }, done.map(function (todo) {
            return todoRow(todo, t, listed, services, refresh, true, lastActive, statusOf, currentId, pendingTidy, runningTidy)
          })) : null) : null)
    }

    function TriggerButton(props) {
      var t = props.t
      var sessionId = props.sessionId
      var readCwd = typeof props.useSessions === 'function'
        ? props.useSessions
        : function () { return '' }
      var cwd = readCwd(function (state) {
        var row = state.byId[sessionId]
        return row === undefined ? undefined : row.cwd
      }) || ''
      var sessionTitle = readCwd(function (state) {
        var row = state.byId[sessionId]
        return row === undefined ? '' : (row.displayTitle || row.title || '')
      }) || ''
      // 待办会话挂的是共用工作区，标题应该跟待办列表一致，不用会话名。
      var todoState = useTodoState()
      var todo = todoForSession(todoState.todos, sessionId)
      useEffect(function () {
        if (!todoState.loaded && !todoState.loading) void todoLoad()
      }, [todoState.loaded, todoState.loading])
      var nameState = useState(basenameOf(cwd))
      var name = nameState[0]
      var setName = nameState[1]
      var panel = usePanelState()
      var isOpen = panel.open && String(panel.sessionId) === String(sessionId)

      useEffect(function () {
        var fallbackName = basenameOf(cwd)
        if (fallbackName !== '') setName(fallbackName)
      }, [cwd])

      var readWorkspaces = typeof props.useWorkspaces === 'function'
        ? props.useWorkspaces
        : function () { return undefined }
      var workspaceTitle = readWorkspaces(function (state) {
        var items = state !== undefined && state.items !== undefined ? state.items : []
        for (var i = 0; i < items.length; i++) {
          var ids = items[i].sessionIds
          if (ids !== undefined && ids.indexOf(sessionId) !== -1) return items[i].title
        }
        return undefined
      })
      // 待办会话的名字以待办为准：会话标题是模型按内容起的，会跟列表里的名字对不上。
      var label = todo !== null
        ? (todo.title || sessionTitle || t('todoMode'))
        : (workspaceTitle || (name === '' ? t('context') : name))
      var triggerTitle = todo !== null ? t('todoTriggerTitle', { name: label }) : t('triggerTitle', { name: label })
      return h('button', {
        type: 'button',
        className: 'dwc-trigger',
        title: triggerTitle,
        'aria-label': triggerTitle,
        'aria-expanded': isOpen,
        'aria-controls': 'dsh-project-panel',
        onClick: function () {
          if (isOpen) panelRequestClose()
          else panelSet({ open: true, sessionId: sessionId, cwd: cwd })
        },
      },
      Icon(ICON_CONTEXT),
      h('span', { className: 'dwc-name' }, label))
    }

    function ContextOverlay(props) {
      var panel = usePanelState()
      var readSessions = typeof props.useSessions === 'function'
        ? props.useSessions
        : function () { return undefined }
      var currentSessionId = readSessions(function (state) {
        var rows = Object.keys(state.byId).map(function (id) { return state.byId[id] })
        var current = rows.find(function (session) {
          return session.retainedBy !== undefined && session.retainedBy.mainView > 0
        })
        return current === undefined ? undefined : current.id
      })
      if (!panel.open) return null
      var visible = currentSessionId === undefined || panel.sessionId === currentSessionId
      // 切到别的会话时只隐藏，不卸载：切回来草稿还在。
      return h('div', { hidden: !visible },
        h(ContextPanel, {
          sessionId: panel.sessionId,
          cwd: panel.cwd,
          t: props.t,
          onClose: function () { panelSet({ open: false }) },
        }))
    }

    function ContextPanel(props) {
      var t = props.t
      var sessionId = props.sessionId
      var cwd = props.cwd || ''
      // 待办会话没有工作区：面板只留状态，不读也不写 workspace 上下文。
      var todoState = useTodoState()
      var todo = todoForSession(todoState.todos, sessionId)
      var isTodo = todo !== null
      useEffect(function () {
        if (!todoState.loaded && !todoState.loading) void todoLoad()
      }, [todoState.loaded, todoState.loading])

      var phaseState = useState('loading')
      var phase = phaseState[0]
      var setPhase = phaseState[1]
      var dataState = useState(null)
      var data = dataState[0]
      var setData = dataState[1]
      var contentState = useState('')
      var content = contentState[0]
      var setContent = contentState[1]
      var savedState = useState('')
      var saved = savedState[0]
      var setSaved = savedState[1]
      // 载入时编辑器里的原始草稿。关闭/重载只跟它比，模板预填不算“改过”。
      var baselineState = useState('')
      var baseline = baselineState[0]
      var setBaseline = baselineState[1]
      var noticeState = useState(null)
      var notice = noticeState[0]
      var setNotice = noticeState[1]
      var busyState = useState(false)
      var busy = busyState[0]
      var setBusy = busyState[1]
      var tabState = useState('edit')
      var tab = tabState[0]
      var setTab = tabState[1]
      var previewState = useState('')
      var preview = previewState[0]
      var setPreview = previewState[1]
      var previewErrorState = useState('')
      var previewError = previewErrorState[0]
      var setPreviewError = previewErrorState[1]
      var previewBusyState = useState(false)
      var previewBusy = previewBusyState[0]
      var setPreviewBusy = previewBusyState[1]
      var statusState = useState(null)
      var status = statusState[0]
      var setStatus = statusState[1]
      var statusPhaseState = useState('idle')
      var statusPhase = statusPhaseState[0]
      var setStatusPhase = statusPhaseState[1]
      var statusErrorState = useState('')
      var statusError = statusErrorState[0]
      var setStatusError = statusErrorState[1]
      var conflictState = useState(false)
      var conflict = conflictState[0]
      var setConflict = conflictState[1]
      var confirmState = useState('')
      var confirmAction = confirmState[0]
      var setConfirmAction = confirmState[1]
      var textareaRef = useRef(null)
      var closeRef = useRef(null)

      useEffect(function () {
        if (closeRef.current !== null) closeRef.current.focus()
      }, [])

      var dirty = content !== saved
      // 相对载入时的草稿有没有实际改动。模板预填、磁盘为空而编辑器里有模板这些情况
      // 都不算改动，关闭时直接关，不再问要不要放弃。
      var touched = content !== baseline
      var injectable = hasInjectableText(content)
      var sections = data === null ? [] : analyzeSections(content, data.sections)
      var filledCount = sections.filter(function (section) { return section.filled }).length

      function load() {
        setPhase('loading')
        setData(null)
        setConfirmAction('')
        setNotice(null)
        requestJson('/context', { session: sessionId, cwd: cwd })
          .then(function (payload) {
            if (payload.ok !== true) {
              setPhase('error')
              var detail = payload.error || ('HTTP ' + payload.httpStatus)
              setNotice({ kind: 'error', text: t('hostNotReady', { message: detail }) })
              return
            }
            var exists = payload.context.exists === true
            var hasText = exists && payload.context.injectable === true
            var body = hasText ? payload.context.content : payload.template
            setData(payload)
            setContent(body)
            setBaseline(body)
            setConflict(false)
            setSaved(hasText ? body : (exists ? '' : body))
            setPhase('ready')
            setPreview('')
            setPreviewError('')
            setNotice(hasText ? null : { kind: 'info', text: exists ? t('clearedNotice') : t('emptyNotice') })
          })
          .catch(function (error) {
            setPhase('error')
            setNotice({ kind: 'error', text: t('hostNotReady', { message: error instanceof Error ? error.message : String(error) }) })
          })
      }

      useEffect(function () {
        if (isTodo) {
          setPhase('ready')
          return
        }
        load()
      }, [sessionId, cwd, isTodo])

      // 待办面板只有一个标签：直接切到状态并拉一次。
      useEffect(function () {
        if (!isTodo) return
        setTab('status')
        loadStatus()
      }, [isTodo, sessionId])

      // 切了会话，状态也必须跟着换：只读当前会话自己的那一份。
      useEffect(function () {
        if (tab === 'status') loadStatus()
      }, [sessionId])

      function save() {
        if (busy || data === null) return
        if (conflict) {
          setConfirmAction('overwrite')
          return
        }
        if (!dirty && data.context.exists === true) return
        if (!injectable) {
          setConfirmAction('empty-save')
          return
        }
        doSave(false)
      }

      function doSave(force) {
        if (busy || data === null) return
        setBusy(true)
        setNotice(null)
        requestJson('/context', null, {
          method: 'POST',
          body: JSON.stringify({
            session: sessionId,
            cwd: cwd,
            content: content,
            baseVersion: force === true ? undefined : (data.context.exists === true ? data.context.version : ''),
          }),
        }).then(function (payload) {
          setBusy(false)
          if (payload.ok === true) {
            setData(payload)
            setSaved(content)
            setBaseline(content)
            setConflict(false)
            setNotice({ kind: 'ok', text: payload.context.injectable === true ? t('saved') : t('savedEmpty') })
            if (tab === 'preview') loadPreview()
            return
          }
          if (payload.code === 'conflict' && payload.current !== undefined) {
            setConflict(true)
            setNotice({ kind: 'warn', text: t('conflict') })
            return
          }
          setNotice({ kind: 'error', text: t('saveFailed', { message: payload.error || 'HTTP ' + payload.httpStatus }) })
        }).catch(function (error) {
          setBusy(false)
          setNotice({ kind: 'error', text: t('saveFailed', { message: error instanceof Error ? error.message : String(error) }) })
        })
      }

      function reload() {
        if (touched) {
          setConfirmAction('reload')
          return
        }
        load()
      }

      function doReload() {
        setConfirmAction('')
        load()
      }

      function openInApp() {
        if (data === null || data.context.exists !== true) {
          setNotice({ kind: 'info', text: t('openMissing') })
          return
        }
        requestJson('/open', { session: sessionId, cwd: cwd }, { method: 'POST' })
          .then(function (payload) {
            if (payload.ok !== true) setNotice({ kind: 'error', text: t('openFailed', { message: payload.error || '' }) })
          })
          .catch(function (error) {
            setNotice({ kind: 'error', text: t('openFailed', { message: error instanceof Error ? error.message : String(error) }) })
          })
      }

      function loadPreview() {
        setPreviewBusy(true)
        setPreviewError('')
        requestJson('/preview', { session: sessionId, cwd: cwd })
          .then(function (payload) {
            setPreviewBusy(false)
            if (payload.ok === true) {
              setPreview(payload.prompt || '')
            } else {
              setPreview('')
              setPreviewError(payload.error || ('HTTP ' + payload.httpStatus))
            }
          })
          .catch(function (error) {
            setPreviewBusy(false)
            setPreview('')
            setPreviewError(error instanceof Error ? error.message : String(error))
          })
      }

      function switchTab(next) {
        setTab(next)
        if (next === 'preview') loadPreview()
        if (next === 'status') loadStatus()
      }

      /** 状态由 dsh-session-tidy 提供；没装就显示一行说明，不当成错误。 */
      function loadStatus() {
        setStatusPhase('loading')
        setStatusError('')
        fetch('/plugins/dsh-project/status/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-DSH-Project': '1' },
          body: JSON.stringify({ sessionId: sessionId }),
        })
          .then(function (response) {
            return response.json().catch(function () { return {} }).then(function (payload) {
              return { ok: response.ok, httpStatus: response.status, payload: payload }
            })
          })
          .then(function (result) {
            if (result.httpStatus === 404) {
              setStatusPhase('missing')
              return
            }
            if (result.ok !== true) {
              setStatusPhase('error')
              setStatusError((result.payload && result.payload.error) || ('HTTP ' + result.httpStatus))
              return
            }
            setStatus(result.payload.status || null)
            setStatusPhase('ready')
          })
          .catch(function (error) {
            setStatusPhase('error')
            setStatusError(error instanceof Error ? error.message : String(error))
          })
      }

      function scrollToSection(section) {
        var textarea = textareaRef.current
        if (textarea === null) return
        var aliases = section.aliases !== undefined ? section.aliases : [section.title]
        var keys = {}
        for (var a = 0; a < aliases.length; a++) keys[normalizeHeading(aliases[a])] = true
        var lines = String(textarea.value).split('\n')
        var offset = 0
        for (var i = 0; i < lines.length; i++) {
          var heading = /^##\s+(.+?)\s*$/.exec(lines[i])
          if (heading !== null && keys[normalizeHeading(heading[1])] === true) {
            textarea.focus()
            var caret = offset + lines[i].length
            textarea.setSelectionRange(caret, caret)
            return
          }
          offset += lines[i].length + 1
        }
      }

      function jumpToSection(section) {
        setTab('edit')
        requestAnimationFrame(function () {
          requestAnimationFrame(function () { scrollToSection(section) })
        })
      }

      function requestClose() {
        if (touched) {
          setConfirmAction('close')
          return
        }
        if (typeof props.onClose === 'function') props.onClose()
      }

      var requestCloseRef = useRef(null)
      requestCloseRef.current = requestClose
      useEffect(function () {
        PANEL_STATE.closeHandler = function () {
          if (requestCloseRef.current !== null) requestCloseRef.current()
        }
        return function () { PANEL_STATE.closeHandler = null }
      }, [])

      useEffect(function () {
        function onKeyDown(event) {
          if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return
          event.stopPropagation()
          if (confirmAction !== '') {
            setConfirmAction('')
            return
          }
          requestClose()
        }
        document.addEventListener('keydown', onKeyDown, true)
        return function () { document.removeEventListener('keydown', onKeyDown, true) }
      }, [confirmAction, touched])

      var noticeView = notice === null ? null : h('div', { className: 'dwc-notice' + (notice.kind === 'error' ? ' is-error' : notice.kind === 'ok' ? ' is-ok' : notice.kind === 'warn' ? ' is-warn' : '') },
        h('span', null, notice.text),
        notice.kind === 'warn' ? h('button', { type: 'button', onClick: reload }, t('conflictReload')) : null)

      var header = h('div', { className: 'dwc-panel-top' },
        h('div', { className: 'dwc-head' },
          h('div', { className: 'dwc-title-row' },
            h('h2', { className: 'dwc-ws' }, isTodo ? (todo.title || t('todoMode')) : data !== null ? data.workspace.title : t('title')),
            !isTodo && data !== null ? h('span', { className: 'dwc-chip' + (data.context.injectable ? ' is-active' : '') }, data.context.injectable ? t('active') : t('notSet')) : null),
          h('p', { className: 'dwc-sub' }, isTodo ? t('todoPanelSubtitle') : t('subtitle')),
          !isTodo && data !== null ? h('p', { className: 'dwc-path' },
            h('code', { title: data.context.absolutePath }, data.context.displayPath),
            data.workspace.registered === false ? h('span', null, t('notRegistered')) : null) : null),
        h('button', { type: 'button', ref: closeRef, className: 'dwc-iconbtn', title: t('close'), 'aria-label': t('close'), onClick: requestClose }, Icon(ICON_CLOSE)))

      // 预览是一次性动作，不占常驻标签：工具栏最右边一个不起眼的眼睛。
      var toolbar = isTodo
        ? h('div', { className: 'dwc-toolbar' },
            h('button', { type: 'button', className: 'dwc-tab is-active' }, t('statusTab')),
            h('span', { className: 'dwc-spacer' }),
            h('button', { type: 'button', className: 'dwc-iconbtn', title: t('statusRefresh'), 'aria-label': t('statusRefresh'), onClick: loadStatus, disabled: statusPhase === 'loading' }, Icon(ICON_REFRESH)))
        : h('div', { className: 'dwc-toolbar' },
            h('button', { type: 'button', className: 'dwc-tab' + (tab === 'edit' ? ' is-active' : ''), onClick: function () { switchTab('edit') } }, t('edit')),
            h('button', { type: 'button', className: 'dwc-tab' + (tab === 'status' ? ' is-active' : ''), onClick: function () { switchTab('status') } }, t('statusTab')),
            h('span', { className: 'dwc-spacer' }),
            tab === 'status' ? h('button', { type: 'button', className: 'dwc-iconbtn', title: t('statusRefresh'), 'aria-label': t('statusRefresh'), onClick: loadStatus, disabled: statusPhase === 'loading' }, Icon(ICON_REFRESH)) : null,
            tab === 'preview' ? h('button', { type: 'button', className: 'dwc-iconbtn', title: t('refresh'), 'aria-label': t('refresh'), onClick: loadPreview, disabled: previewBusy }, Icon(ICON_REFRESH)) : null,
            h('button', { type: 'button', className: 'dwc-iconbtn' + (tab === 'preview' ? ' is-active' : ''), title: t('preview'), 'aria-label': t('preview'), 'aria-pressed': tab === 'preview', onClick: function () { switchTab(tab === 'preview' ? 'edit' : 'preview') } }, Icon(ICON_EYE)),
            h('button', { type: 'button', className: 'dwc-iconbtn', title: t('reload'), 'aria-label': t('reload'), onClick: reload, disabled: busy }, Icon(ICON_REFRESH)),
            h('button', { type: 'button', className: 'dwc-iconbtn', title: t('open'), 'aria-label': t('open'), onClick: openInApp, disabled: busy || data === null || data.context.exists !== true }, Icon(ICON_OPEN)))

      var structureLabel = t('structure') + ' ' + filledCount + '/' + sections.length
        + (injectable && filledCount === 0 ? ' · ' + t('freeform') : '')
      var structure = h('div', { className: 'dwc-structure' }, [
        h('span', { key: 'label', className: 'dwc-meta', title: t('structureHint') }, structureLabel),
      ].concat(sections.map(function (section) {
        return h('button', {
          key: section.key,
          type: 'button',
          className: 'dwc-section' + (section.filled ? ' is-filled' : ''),
          title: section.hint,
          'aria-label': section.title + '：' + (section.filled ? t('filled') : t('empty')),
          onClick: function () { jumpToSection(section) },
        },
        h('span', { className: 'dwc-section-dot', 'aria-hidden': 'true' }),
        h('span', null, section.title))
      })))

      var editor = h('div', { className: 'dwc-editor' },
        h('textarea', {
          className: 'dwc-input',
          ref: textareaRef,
          value: content,
          spellCheck: false,
          wrap: 'soft',
          placeholder: t('noContent'),
          'aria-label': t('editorLabel'),
          onChange: function (event) { setContent(event.target.value) },
          onKeyDown: function (event) {
            if (event.key === 'Tab' && !event.shiftKey) {
              event.preventDefault()
              var textarea = event.currentTarget
              var start = textarea.selectionStart
              var end = textarea.selectionEnd
              var next = content.slice(0, start) + '  ' + content.slice(end)
              setContent(next)
              requestAnimationFrame(function () {
                textarea.setSelectionRange(start + 2, start + 2)
              })
            }
          },
        }))

      var previewView = previewError !== ''
        ? h('div', { className: 'dwc-preview is-error' },
            h('span', null, t('previewFailed', { message: previewError })),
            h('button', { type: 'button', className: 'dwc-btn', onClick: loadPreview, disabled: previewBusy }, Icon(ICON_REFRESH), t('refresh')))
        : preview === ''
          ? h('div', { className: 'dwc-preview is-empty' }, t('previewEmpty'))
          : h('pre', { className: 'dwc-preview' }, preview)

      /** 状态一节：标题独占一行，正文跟在下面；列表竖排。空值不占位。 */
      function statusSection(key, value) {
        if (Array.isArray(value)) {
          if (value.length === 0) return null
          return h('section', { key: key, className: 'dwc-status-section' },
            h('h3', { className: 'dwc-status-heading' }, t(key)),
            h('ul', { className: 'dwc-status-list' }, value.map(function (entry, index) {
              var text = entry !== null && typeof entry === 'object' && typeof entry.text === 'string'
                ? (entry.why ? entry.text + '（' + entry.why + '）' : entry.text)
                : entry
              return h('li', { key: index }, text)
            })))
        }
        if (typeof value !== 'string' || value === '') return null
        return h('section', { key: key, className: 'dwc-status-section' },
          h('h3', { className: 'dwc-status-heading' }, t(key)),
          h('p', { className: 'dwc-status-para' }, value))
      }
      // 顺序按「整件事 → 这一段」排：目标、现状，然后是上一轮、待办、建议，最后是长期约束。
      var statusRows = status === null ? [] : [
        statusSection('statusGoal', status.goal),
        statusSection('statusState', status.state),
        statusSection('statusSummary', status.summary),
        statusSection('statusTodo', status.todo),
        statusSection('statusDoing', status.doing),
        statusSection('statusNext', status.next),
        statusSection('statusDecisions', status.decisions),
        statusSection('statusRules', status.rules),
      ]
      var statusView = statusPhase === 'loading'
        ? h('div', { className: 'dwc-preview is-empty' }, t('loading'))
        : statusPhase === 'missing'
          ? h('div', { className: 'dwc-preview is-empty' }, t('statusMissing'))
          : statusPhase === 'error'
            ? h('div', { className: 'dwc-preview is-error' },
                h('span', null, t('statusFailed', { message: statusError })),
                h('button', { type: 'button', className: 'dwc-btn', onClick: loadStatus }, Icon(ICON_REFRESH), t('statusRefresh')))
            : status === null
              ? h('div', { className: 'dwc-preview is-empty' }, t('statusEmpty'))
              : h('div', { className: 'dwc-status' }, statusRows.concat([
                  h('div', { key: 'meta', className: 'dwc-status-meta' },
                    t('statusUpdated', { time: new Date(status.updatedAt).toLocaleString() })),
                ]))

      var confirmMessage = confirmAction === 'close'
        ? t('closeConfirm')
        : confirmAction === 'reload' ? t('reloadConfirm')
          : confirmAction === 'overwrite' ? t('overwriteConfirm') : t('emptySaveConfirm')
      var confirmBar = confirmAction === '' ? null : h('div', { className: 'dwc-confirm' },
        h('span', null, confirmMessage),
        h('button', { type: 'button', className: 'dwc-btn', onClick: function () { setConfirmAction('') } },
          confirmAction === 'empty-save' ? t('keepFilling') : t('keepEditing')),
        h('button', {
          type: 'button',
          className: 'dwc-btn',
          onClick: function () {
            if (confirmAction === 'close') {
              setConfirmAction('')
              if (typeof props.onClose === 'function') props.onClose()
            } else if (confirmAction === 'reload') {
              doReload()
            } else if (confirmAction === 'overwrite') {
              setConfirmAction('')
              doSave(true)
            } else {
              setConfirmAction('')
              doSave(false)
            }
          },
        }, confirmAction === 'close' ? t('discard') : confirmAction === 'empty-save' ? t('saveAnyway') : confirmAction === 'overwrite' ? t('overwrite') : t('discard')))

      var footer = h('div', { className: 'dwc-foot' },
        touched ? h('span', { className: 'dwc-dirty' }, t('dirty')) : null,
        h('span', { className: 'dwc-meta' }, t('chars', { n: bytes(content) })),
        data !== null && data.context.mtimeMs > 0
          ? h('span', { className: 'dwc-meta' }, t('updatedAt', { time: new Date(data.context.mtimeMs).toLocaleString() }))
          : null,
        h('span', { className: 'dwc-spacer' }),
        h('button', {
          type: 'button',
          className: 'dwc-btn is-primary',
          onClick: save,
          disabled: busy || data === null || (!dirty && data.context.exists === true && !conflict),
        }, Icon(ICON_SAVE), busy ? t('saving') : conflict ? t('overwrite') : t('save')))

      return h('div', {
        id: 'dsh-project-panel',
        className: 'dwc-panel',
        role: 'region',
        'aria-label': isTodo ? t('todoMode') : t('title'),
      },
          header,
          noticeView,
          phase === 'error' ? null : toolbar,
          phase === 'error' || isTodo ? null : tab === 'edit' ? structure : null,
          isTodo
            ? statusView
            : phase === 'loading'
              ? h('div', { className: 'dwc-preview is-empty' }, t('loading'))
              : phase === 'error'
                ? h('div', { className: 'dwc-preview is-error' }, h('button', { type: 'button', className: 'dwc-btn', onClick: load }, Icon(ICON_REFRESH), t('reload')))
                : (tab === 'edit' ? editor : tab === 'status' ? statusView : previewView),
          confirmBar,
          isTodo || phase === 'error' ? null : footer)
    }


    /** 整理弹框：命令回调不在 React 树里，用纯 DOM，切换会话不会被卸载。 */
    function tidyEl(tag, className, text) {
      var node = document.createElement(tag)
      if (className) node.className = className
      if (text !== undefined) node.textContent = text
      return node
    }

    function tidyRequest(path, body) {
      var controller = new AbortController()
      // 长会话整理前会先跑一次 compact，留足两次模型调用的时间。
      var timer = setTimeout(function () { controller.abort() }, 300000)
      return fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-DSH-Project': '1' },
        body: JSON.stringify(body),
        signal: controller.signal,
      }).then(function (response) {
        return response.json().catch(function () { return {} }).then(function (data) {
          return { ok: response.ok, status: response.status, data: data }
        })
      }).catch(function (error) {
        if (controller.signal.aborted) throw new Error('timeout')
        throw error
      }).finally(function () {
        clearTimeout(timer)
      })
    }

    function tidyErrorText(error, t) {
      if (error !== null && error !== undefined && error.message === 'timeout') return t('tidyTimeout')
      return error instanceof Error ? error.message : String(error)
    }

    function tidyMessage(result, t) {
      return (result.data && (result.data.error || result.data.message)) || t('tidyUnknown')
    }

    function tidyToast(text) {
      var node = tidyEl('div', 'dst-toast', text)
      document.body.appendChild(node)
      setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node)
      }, 4200)
    }

    /** 待办弹框的公共壳：标题、正文、底栏、Esc 关闭。 */
    function todoDialogShell(t, title) {
      var overlay = tidyEl('div', 'dst-overlay')
      var panel = tidyEl('div', 'dst-panel')
      var head = tidyEl('div', 'dst-head')
      head.appendChild(tidyEl('div', 'dst-title', title))
      var body = tidyEl('div', 'dst-body')
      var foot = tidyEl('div', 'dst-foot')
      panel.appendChild(head)
      panel.appendChild(body)
      panel.appendChild(foot)
      overlay.appendChild(panel)
      document.body.appendChild(overlay)
      var closed = false
      function close() {
        if (closed) return
        closed = true
        window.removeEventListener('keydown', onKey, true)
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay)
      }
      function onKey(event) {
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        }
      }
      window.addEventListener('keydown', onKey, true)
      return { body: body, foot: foot, close: close, isClosed: function () { return closed } }
    }

    /** 建/编辑待办共用的范围输入框。 */
    function todoScopeField(t, value) {
      var field = tidyEl('label', 'dwc-todo-field')
      field.appendChild(tidyEl('span', 'dwc-todo-label', t('todoScopeLabel')))
      var input = document.createElement('textarea')
      input.className = 'dwc-todo-text'
      input.rows = 4
      input.placeholder = t('todoScopePlaceholder')
      input.value = value || ''
      field.appendChild(input)
      field.appendChild(tidyEl('div', 'dst-note', t('todoScopeHint')))
      return { field: field, input: input }
    }

    /** 一行一个绝对路径；有相对路径就返回错误文案。 */
    function todoReadScope(input, t) {
      var scope = input.value.split(/\r?\n/).map(function (line) {
        return line.trim()
      }).filter(function (line) {
        return line !== ''
      })
      for (var i = 0; i < scope.length; i++) {
        if (!isAbsolutePath(scope[i])) return { error: t('todoScopeInvalid', { path: scope[i] }) }
      }
      return { scope: scope }
    }

    /**
     * 输入法组词时的回车是确认候选词，不能当提交。除了 isComposing / keyCode 229，
     * 还要挡住 Safari 在 compositionend 之后 10ms 内补发的那个 Enter。
     */
    function imeComposing(input) {
      var state = { active: false, until: 0 }
      input.addEventListener('compositionstart', function () { state.active = true })
      input.addEventListener('compositionend', function () {
        state.active = false
        state.until = Date.now() + 10
      })
      input.addEventListener('blur', function () {
        state.active = false
        state.until = 0
      })
      return function (event) {
        return state.active || Date.now() < state.until || event.isComposing === true || event.keyCode === 229
      }
    }

    function todoCreateDialog(t, services, refresh) {
      var ui = todoDialogShell(t, t('todoNewTitle'))
      var titleField = tidyEl('label', 'dwc-todo-field')
      titleField.appendChild(tidyEl('span', 'dwc-todo-label', t('todoTitleLabel')))
      var titleInput = document.createElement('input')
      titleInput.className = 'dwc-todo-text'
      titleInput.placeholder = t('todoTitlePlaceholder')
      titleField.appendChild(titleInput)
      ui.body.appendChild(titleField)

      var scopeField = todoScopeField(t, '')
      ui.body.appendChild(scopeField.field)

      var cancel = tidyEl('button', 'dst-btn', t('todoCancel'))
      cancel.type = 'button'
      cancel.addEventListener('click', ui.close)
      var confirm = tidyEl('button', 'dst-btn', t('todoCreate'))
      confirm.type = 'button'
      confirm.dataset.primary = 'true'
      ui.foot.appendChild(tidyEl('div', 'dst-spacer'))
      ui.foot.appendChild(cancel)
      ui.foot.appendChild(confirm)

      titleInput.focus()
      var composing = imeComposing(titleInput)
      titleInput.addEventListener('keydown', function (event) {
        // 组词中的回车留给输入法，别顺手把待办提交了。
        if (event.key !== 'Enter' || composing(event)) return
        event.preventDefault()
        submit()
      })
      confirm.addEventListener('click', submit)

      function submit() {
        if (confirm.disabled) return
        var title = titleInput.value.trim()
        if (title === '') {
          titleInput.focus()
          return
        }
        var scopeResult = todoReadScope(scopeField.input, t)
        if (scopeResult.error !== undefined) {
          window.alert(scopeResult.error)
          return
        }
        var scope = scopeResult.scope
        var live = typeof services === 'function' ? services() : {}
        var sessions = live.sessions
        if (!sessions || typeof sessions.create !== 'function') {
          window.alert(t('tidyNoWorkspace'))
          return
        }
        confirm.disabled = true
        confirm.textContent = t('todoCreating')
        var prepared = null
        todoRequest('/todos/prepare', { title: title }).then(function (preparedResult) {
          if (!preparedResult.ok) throw new Error(tidyMessage(preparedResult, t))
          var data = preparedResult.data || {}
          prepared = data
          // 会话开在待办共用工作区里：不这么做，dsh 会把它当成没有归属的空会话，
          // 要求先选文件夹，选了之后另建一条会话，待办手里这条就丢了。
          return todoStartSession(services, data.workspaceId, data.cwd).then(function (sessionId) {
            return todoRequest('/todos/create', {
              id: data.id,
              title: title,
              scope: scope,
              sessionId: sessionId,
              cwd: data.cwd,
              workspaceId: data.workspaceId,
            }).then(function (created) {
              if (!created.ok) {
                tidyRequest('/plugins/dsh-session-kit/delete', { sessionId: sessionId }).catch(function () {})
                var failure = new Error(tidyMessage(created, t))
                failure.status = created.status
                throw failure
              }
              ui.close()
              void todoLoad()
              return tidyListSession(sessions, sessionId).then(function () {
                try {
                  if (live.navigation && typeof live.navigation.openSession === 'function') live.navigation.openSession(sessionId)
                } catch (error) {
                  console.warn('[dsh-project] todo open failed', error)
                }
              })
            })
          })
        }).catch(function (error) {
          // 共用的工作区可能还有别的待办在用：这一步失败只清掉这次准备出来的空记录，
          // 一条待办都不剩时 Host 才会把共用工作区收掉。
          if (prepared !== null && error.status !== 409) void todoDiscardPrepared(prepared)
          confirm.disabled = false
          confirm.textContent = t('todoCreate')
          window.alert(t('todoCreateFailed', { message: tidyErrorText(error, t) }))
        })
      }
    }

    /** 在待办共用工作区里开一条会话；工作区没了就退回 cwd，至少能用。 */
    function todoStartSession(services, workspaceId, cwd) {
      var live = typeof services === 'function' ? services() : {}
      var sessions = live.sessions
      if (!sessions || typeof sessions.create !== 'function') {
        return Promise.reject(new Error('sessions unavailable'))
      }
      if (typeof workspaceId === 'string' && workspaceId !== '') {
        return Promise.resolve(sessions.create({ workspaceId: workspaceId })).catch(function (error) {
          console.warn('[dsh-project] todo workspace session failed, falling back to cwd', error)
          return Promise.resolve(sessions.create({ cwd: cwd }))
        })
      }
      return Promise.resolve(sessions.create({ cwd: cwd }))
    }

    /** 建临时会话时独占：按钮会重挂，组件里的 state 挡不住连点。 */
    var QUICK_CREATING = false

    /**
     * 临时会话：不写待办记录，直接在待办共用目录里开一条空会话并打开。
     * 目录和工作区由 prepare 现建；建会话失败就按「准备到一半放弃」收尾，
     * 一条待办、一条会话都不剩时共用工作区跟着收掉。
     */
    function todoQuickSession(t, services, onBusy) {
      if (QUICK_CREATING) return
      var live = typeof services === 'function' ? services() : {}
      var sessions = live.sessions
      if (!sessions || typeof sessions.create !== 'function') {
        window.alert(t('todoQuickNoSessions'))
        return
      }
      QUICK_CREATING = true
      if (typeof onBusy === 'function') onBusy(true)
      var prepared = null
      function notifyOpenFailed(error) {
        console.warn('[dsh-project] quick session open failed', error)
        window.alert(t('todoQuickOpenFailed', { message: tidyErrorText(error, t) }))
      }
      todoRequest('/todos/prepare', {}).then(function (result) {
        if (!result.ok) throw new Error(tidyMessage(result, t))
        prepared = result.data || {}
        // 先把共用目录记下来：老 Host 的列表不带 cwd，靠 prepare 这个值也能认出临时会话。
        if (typeof prepared.cwd === 'string' && prepared.cwd !== '') todoSet({ cwd: prepared.cwd })
        return todoStartSession(services, prepared.workspaceId, prepared.cwd).then(function (sessionId) {
          return tidyListSession(sessions, sessionId).then(function () {
            try {
              var opening = live.navigation && typeof live.navigation.openSession === 'function'
                ? live.navigation.openSession(sessionId)
                : undefined
              // openSession 可能是异步的；失败要说出来，否则按钮恢复了但什么都没发生。
              if (opening !== undefined && opening !== null && typeof opening.then === 'function') {
                opening.catch(notifyOpenFailed)
              }
            } catch (error) {
              notifyOpenFailed(error)
            }
          })
        })
      }).catch(function (error) {
        if (prepared !== null) void todoDiscardPrepared(prepared)
        console.warn('[dsh-project] quick session failed', error)
        window.alert(t('todoQuickFailed', { message: tidyErrorText(error, t) }))
      }).finally(function () {
        QUICK_CREATING = false
        if (typeof onBusy === 'function') onBusy(false)
      })
    }

    /** 准备到一半就放弃：删掉这次的空记录；共用工作区由 Host 按剩余待办和会话决定收不收。 */
    function todoDiscardPrepared(data) {
      if (data === null || typeof data !== 'object' || typeof data.id !== 'string' || data.id === '') return Promise.resolve()
      return todoRequest('/todos/delete', {
        todoId: data.id,
        workspaceId: typeof data.workspaceId === 'string' ? data.workspaceId : '',
      }).catch(function (error) {
        console.warn('[dsh-project] todo discard failed', error)
      })
    }

    function todoEditDialog(todo, t, services, refresh) {
      var ui = todoDialogShell(t, t('todoEditTitle'))
      var titleField = tidyEl('label', 'dwc-todo-field')
      titleField.appendChild(tidyEl('span', 'dwc-todo-label', t('todoTitleLabel')))
      var titleInput = document.createElement('input')
      titleInput.className = 'dwc-todo-text'
      titleInput.placeholder = t('todoTitlePlaceholder')
      titleInput.value = todo.title || ''
      titleField.appendChild(titleInput)
      ui.body.appendChild(titleField)

      var scopeField = todoScopeField(t, Array.isArray(todo.scope) ? todo.scope.join('\n') : '')
      ui.body.appendChild(scopeField.field)

      var cancel = tidyEl('button', 'dst-btn', t('todoCancel'))
      cancel.type = 'button'
      cancel.addEventListener('click', ui.close)
      var confirm = tidyEl('button', 'dst-btn', t('todoSave'))
      confirm.type = 'button'
      confirm.dataset.primary = 'true'
      ui.foot.appendChild(tidyEl('div', 'dst-spacer'))
      ui.foot.appendChild(cancel)
      ui.foot.appendChild(confirm)

      titleInput.focus()
      titleInput.select()
      var composing = imeComposing(titleInput)
      titleInput.addEventListener('keydown', function (event) {
        // 组词中的回车留给输入法，别顺手把待办提交了。
        if (event.key !== 'Enter' || composing(event)) return
        event.preventDefault()
        submit()
      })
      confirm.addEventListener('click', submit)

      function submit() {
        if (confirm.disabled) return
        var title = titleInput.value.trim()
        if (title === '') {
          titleInput.focus()
          return
        }
        var scopeResult = todoReadScope(scopeField.input, t)
        if (scopeResult.error !== undefined) {
          window.alert(scopeResult.error)
          return
        }
        confirm.disabled = true
        todoRequest('/todos/edit', { todoId: todo.id, title: title, scope: scopeResult.scope }).then(function (result) {
          if (!result.ok) throw new Error(tidyMessage(result, t))
          ui.close()
          void todoLoad()
          // 会话标题是侧栏上的名字，跟着待办标题改一次，别让两处打架。
          if (title !== todo.title && typeof todo.sessionId === 'string' && todo.sessionId !== '') {
            var live = typeof services === 'function' ? services() : {}
            tidyRenameSession(live.sessions, todo.sessionId, title).catch(function () {})
          }
        }).catch(function (error) {
          confirm.disabled = false
          window.alert(t('todoEditFailed', { message: tidyErrorText(error, t) }))
        })
      }
    }

    function todoDeleteDialog(todo, t, services, refresh) {
      var ui = todoDialogShell(t, t('todoDeleteTitle'))
      ui.body.appendChild(tidyEl('div', 'dst-note', t('todoDeleteConfirm', { title: todo.title || '未命名待办' })))
      var cancel = tidyEl('button', 'dst-btn', t('todoCancel'))
      cancel.type = 'button'
      cancel.addEventListener('click', ui.close)
      var confirm = tidyEl('button', 'dst-btn', t('todoDelete'))
      confirm.type = 'button'
      confirm.dataset.primary = 'true'
      ui.foot.appendChild(tidyEl('div', 'dst-spacer'))
      ui.foot.appendChild(cancel)
      ui.foot.appendChild(confirm)
      confirm.addEventListener('click', function () {
        if (confirm.disabled) return
        confirm.disabled = true
        todoRequest('/todos/delete', {
          todoId: todo.id,
          workspaceId: typeof todo.workspaceId === 'string' ? todo.workspaceId : '',
        }).then(function (result) {
          if (!result.ok) throw new Error(tidyMessage(result, t))
          ui.close()
          void todoLoad()
          // 先删记录再删会话：删失败只留一条孤儿会话，不会出现指向死记录的待办。
          if (typeof todo.sessionId === 'string' && todo.sessionId !== '') {
            setTimeout(function () { todoPurgeSession(todo.sessionId, t, 0) }, 200)
          }
        }).catch(function (error) {
          confirm.disabled = false
          window.alert(t('todoDeleteFailed', { message: tidyErrorText(error, t) }))
        })
      })
    }

    /** 待办没了，把它的会话也删掉；被占用就退让着重试几次。 */
    function todoPurgeSession(sessionId, t, attempt) {
      tidyRequest('/plugins/dsh-session-kit/delete', { sessionId: sessionId }).then(function (result) {
        if (result.ok) {
          void todoLoad()
          return
        }
        if (result.status === 409 && attempt < 10) {
          setTimeout(function () { todoPurgeSession(sessionId, t, attempt + 1) }, 800)
          return
        }
        window.alert(t('todoDeleteSessionLeft', { message: tidyMessage(result, t) }))
      }).catch(function (error) {
        console.warn('[dsh-project] todo session delete failed', error)
        window.alert(t('todoDeleteSessionLeft', { message: tidyErrorText(error, t) }))
      })
    }

    /** 删一条临时会话；会话可能还挂在进程里，409 就退让着重试几次。 */
    function tempPurgeSession(sessionId, t, refresh, attempt, onDone, onFail) {
      tidyRequest('/plugins/dsh-session-kit/delete', { sessionId: sessionId }).then(function (result) {
        if (result.ok) {
          if (typeof refresh === 'function') refresh()
          if (typeof onDone === 'function') onDone()
          return
        }
        if (result.status === 409 && attempt < 10) {
          setTimeout(function () {
            tempPurgeSession(sessionId, t, refresh, attempt + 1, onDone, onFail)
          }, 800)
          return
        }
        if (typeof onFail === 'function') onFail(new Error(tidyMessage(result, t)))
      }).catch(function (error) {
        console.warn('[dsh-project] scratch session delete failed', error)
        if (typeof onFail === 'function') onFail(error)
      })
    }

    function tempDeleteDialog(sessionId, title, t, refresh) {
      var ui = todoDialogShell(t, t('todoTempDeleteTitle'))
      ui.body.appendChild(tidyEl('div', 'dst-note', t('todoTempDeleteConfirm', { title: title })))
      var cancel = tidyEl('button', 'dst-btn', t('todoCancel'))
      cancel.type = 'button'
      cancel.addEventListener('click', ui.close)
      var confirm = tidyEl('button', 'dst-btn', t('todoDelete'))
      confirm.type = 'button'
      confirm.dataset.primary = 'true'
      ui.foot.appendChild(tidyEl('div', 'dst-spacer'))
      ui.foot.appendChild(cancel)
      ui.foot.appendChild(confirm)
      confirm.addEventListener('click', function () {
        if (confirm.disabled) return
        confirm.disabled = true
        tempPurgeSession(sessionId, t, refresh, 0, function () {
          ui.close()
        }, function (error) {
          confirm.disabled = false
          window.alert(t('todoTempDeleteFailed', { message: tidyErrorText(error, t) }))
        })
      })
    }

    function todoCloseDialog(todo, t, services, refresh) {
      var ui = todoDialogShell(t, t('todoCloseTitle'))
      ui.body.appendChild(tidyEl('div', 'dst-note', t('todoCloseConfirm', { title: todo.title || '未命名待办' })))
      var cancel = tidyEl('button', 'dst-btn', t('todoCancel'))
      cancel.type = 'button'
      cancel.addEventListener('click', ui.close)
      var confirm = tidyEl('button', 'dst-btn', t('todoClose'))
      confirm.type = 'button'
      confirm.dataset.primary = 'true'
      ui.foot.appendChild(tidyEl('div', 'dst-spacer'))
      ui.foot.appendChild(cancel)
      ui.foot.appendChild(confirm)
      confirm.addEventListener('click', function () {
        if (confirm.disabled) return
        confirm.disabled = true
        todoRequest('/todos/close', { todoId: todo.id }).then(function (result) {
          if (!result.ok) throw new Error(tidyMessage(result, t))
          ui.close()
          void todoLoad()
          // 先关待办再删会话：删失败只留一条孤儿会话，不会出现指向死会话的待办。
          if (typeof todo.sessionId === 'string' && todo.sessionId !== '') {
            setTimeout(function () {
              tidyDeleteOld(todo.sessionId, 0, t, function () { void todoLoad() })
            }, 200)
          }
        }).catch(function (error) {
          confirm.disabled = false
          window.alert(t('todoCloseFailed', { message: tidyErrorText(error, t) }))
        })
      })
    }

    /** 会话被外部删掉后，用待办自己的草稿目录重开一条并绑回去。 */
    function todoReopen(todo, t, services, refresh) {
      var live = typeof services === 'function' ? services() : {}
      var sessions = live.sessions
      var cwd = typeof todo.cwd === 'string' ? todo.cwd : ''
      if (!sessions || typeof sessions.create !== 'function' || cwd === '') {
        window.alert(t('todoReopenFailed', { message: t('todoSessionMissingHint') }))
        return
      }
      todoStartSession(services, todo.workspaceId, cwd).then(function (sessionId) {
        return todoRequest('/todos/bind', { todoId: todo.id, sessionId: sessionId }).then(function (result) {
          if (!result.ok) {
            tidyRequest('/plugins/dsh-session-kit/delete', { sessionId: sessionId }).catch(function () {})
            throw new Error(tidyMessage(result, t))
          }
          void todoLoad()
          return tidyListSession(sessions, sessionId).then(function () {
            try {
              if (live.navigation && typeof live.navigation.openSession === 'function') live.navigation.openSession(sessionId)
            } catch (error) {
              console.warn('[dsh-project] todo reopen open failed', error)
            }
          })
        })
      }).catch(function (error) {
        window.alert(t('todoReopenFailed', { message: tidyErrorText(error, t) }))
      })
    }

    /** 第一次整理没有上一版可比：把整份状态摊开给用户看。 */
    function tidyStatusView(status, t) {
      var rows = []
      ;[
        ['statusGoal', status.goal],
        ['statusState', status.state],
        ['statusSummary', status.summary],
        ['statusNext', status.next],
      ].forEach(function (entry) {
        if (!entry[1]) return
        rows.push(h('div', { className: 'dwc-tidy-row', key: entry[0] },
          h('div', { className: 'dwc-tidy-key' }, t(entry[0])),
          h('div', { className: 'dwc-tidy-val' }, entry[1])))
      })
      ;[
        ['statusDoing', status.doing],
        ['statusTodo', status.todo],
        ['statusRules', status.rules],
        ['statusScope', status.scope],
      ].forEach(function (entry) {
        if (!Array.isArray(entry[1]) || entry[1].length === 0) return
        rows.push(h('div', { className: 'dwc-tidy-row', key: entry[0] },
          h('div', { className: 'dwc-tidy-key' }, t(entry[0])),
          h('div', { className: 'dwc-tidy-val' },
            h('ul', { className: 'dwc-tidy-list' }, entry[1].map(function (item, index) {
              return h('li', { key: index }, item)
            })))))
      })
      if (Array.isArray(status.decisions) && status.decisions.length > 0) {
        rows.push(h('div', { className: 'dwc-tidy-row', key: 'decisions' },
          h('div', { className: 'dwc-tidy-key' }, t('statusDecisions')),
          h('div', { className: 'dwc-tidy-val' },
            h('ul', { className: 'dwc-tidy-list' }, status.decisions.map(function (item, index) {
              return h('li', { key: index }, item.why ? item.text + '（' + item.why + '）' : item.text)
            })))))
      }
      return h('div', { className: 'dwc-tidy-rows' }, rows)
    }

    /** 从工作区快照里找出这个会话挂在哪。 */
    function tidyWorkspaceId(workspaces, sessionId) {
      try {
        var snapshot = workspaces && typeof workspaces.getSnapshot === 'function' ? workspaces.getSnapshot() : undefined
        var items = snapshot !== undefined && snapshot !== null && Array.isArray(snapshot.items) ? snapshot.items : []
        for (var i = 0; i < items.length; i++) {
          var ids = items[i].sessionIds
          if (Array.isArray(ids) && ids.indexOf(sessionId) >= 0) return items[i].workspaceId
        }
      } catch (error) {
        console.warn('[dsh-project] workspace lookup failed', error)
      }
      return undefined
    }

    /** 和上一版比：字段变了、列表加了删了、决策换了。 */
    function tidyDiffView(previous, next, t) {
      var items = [h('div', { className: 'dwc-tidy-note', key: 'title' }, t('diffTitle'))]
      if (!previous) {
        items.push(h('div', { className: 'dwc-tidy-note', key: 'first' }, t('diffFirst')))
        return h('div', { className: 'dwc-tidy-diff' }, items)
      }
      ;[['statusGoal', 'goal'], ['statusState', 'state'], ['statusNext', 'next']].forEach(function (pair) {
        var before = typeof previous[pair[1]] === 'string' ? previous[pair[1]] : ''
        var after = typeof next[pair[1]] === 'string' ? next[pair[1]] : ''
        if (before === after) return
        items.push(h('div', { className: 'dwc-tidy-diff-item', key: 'text-' + pair[1] },
          t(pair[0]) + '：' + (before || '（空）') + ' → ' + (after || '（空）')))
      })
      ;[['statusDoing', 'doing'], ['statusTodo', 'todo'], ['statusRules', 'rules'], ['statusScope', 'scope']].forEach(function (pair) {
        var before = Array.isArray(previous[pair[1]]) ? previous[pair[1]] : []
        var after = Array.isArray(next[pair[1]]) ? next[pair[1]] : []
        after.forEach(function (entry) {
          if (before.indexOf(entry) >= 0) return
          items.push(h('div', { className: 'dwc-tidy-diff-item dwc-tidy-add', key: 'add-' + pair[1] + '-' + entry }, '+ ' + entry))
        })
        before.forEach(function (entry) {
          if (after.indexOf(entry) >= 0) return
          items.push(h('div', { className: 'dwc-tidy-diff-item dwc-tidy-del', key: 'del-' + pair[1] + '-' + entry }, '- ' + entry))
        })
      })
      var beforeDecisions = (previous.decisions || []).map(function (entry) { return entry.text })
      var afterDecisions = (next.decisions || []).map(function (entry) { return entry.text })
      afterDecisions.forEach(function (entry) {
        if (beforeDecisions.indexOf(entry) >= 0) return
        items.push(h('div', { className: 'dwc-tidy-diff-item dwc-tidy-add', key: 'add-decision-' + entry }, '+ ' + entry))
      })
      beforeDecisions.forEach(function (entry) {
        if (afterDecisions.indexOf(entry) >= 0) return
        items.push(h('div', { className: 'dwc-tidy-diff-item dwc-tidy-del', key: 'del-decision-' + entry }, '- ' + entry))
      })
      if (items.length === 1) items.push(h('div', { className: 'dwc-tidy-note', key: 'none' }, t('diffNone')))
      return h('div', { className: 'dwc-tidy-diff' }, items)
    }

    /**
     * 生成好了：结果进输入框上方的确认卡片，不做遮罩、不锁页面。
     * 用户改完点确认才建会话；取消就是把卡片收起来，什么都没动。
     */
    function tidyConfirmShow(sessionId, data, onConfirm) {
      var status = data !== null && data !== undefined && typeof data.status === 'object' && data.status !== null
        ? data.status
        : {}
      tidyConfirmSet({
        open: true,
        sessionId: sessionId,
        status: status,
        previous: data !== null && data !== undefined ? data.previous : null,
        degraded: data !== null && data !== undefined && typeof data.degraded === 'string' ? data.degraded : '',
        compacted: data !== null && data !== undefined && typeof data.compacted === 'string' ? data.compacted : '',
        draft: JSON.stringify(status, null, 2),
        editing: false,
        busy: false,
        error: '',
        onConfirm: onConfirm,
      })
    }

    /** 会话在客户端列表里吗？列表结构变了就当作不确定，别卡住流程。 */
    function tidyIsListed(sessions, sessionId) {
      try {
        var store = sessions && sessions.list
        var snapshot = store && typeof store.getSnapshot === 'function' ? store.getSnapshot() : undefined
        var byId = snapshot && snapshot.byId
        if (byId === undefined || byId === null) return true
        return byId[sessionId] !== undefined
      } catch {
        return true
      }
    }

    /** 新会话建好到出现在列表里有延迟：刷几次，等它可寻址再改名和切换。 */
    function tidyListSession(sessions, sessionId, attempt) {
      if (!sessions || typeof sessions.refresh !== 'function') return Promise.resolve()
      var tries = typeof attempt === 'number' ? attempt : 0
      return Promise.resolve(sessions.refresh()).then(function () {
        if (tidyIsListed(sessions, sessionId) || tries >= 4) return undefined
        return new Promise(function (resolve) { setTimeout(resolve, 150) }).then(function () {
          return tidyListSession(sessions, sessionId, tries + 1)
        })
      }).catch(function (error) {
        console.warn('[dsh-project] tidy list refresh failed', error)
      })
    }

    /**
     * 继承标题。ISessions 上没有 rename，改名得拿住会话引用，
     * 走 SessionBinding 自己的 session.rename —— 和侧栏重命名是同一条路。
     */
    function tidyRenameSession(sessions, sessionId, title) {
      if (typeof title !== 'string' || title === '') return Promise.resolve()
      if (typeof sessions.using !== 'function') {
        return Promise.reject(new Error('sessions.using unavailable'))
      }
      return Promise.resolve(sessions.using(sessionId, { source: 'controllerOperation' }, function (reference) {
        return Promise.resolve(reference.ready).then(function () {
          return reference.binding.session.rename(title)
        }).then(function (result) {
          if (result !== undefined && result !== null && result.ok === false) {
            var reason = result.error && result.error.message ? result.error.message : 'rename rejected'
            throw new Error(reason)
          }
        })
      }))
    }

    /** 旧会话可能还挂在进程里：409 就退让重试，几次之后再放弃。 */
    function tidyDeleteOld(sessionId, attempt, t, refresh) {
      tidyRequest('/plugins/dsh-session-kit/delete', { sessionId: sessionId }).then(function (result) {
        if (result.ok) {
          if (typeof refresh === 'function') refresh()
          return
        }
        if (result.status === 409 && attempt < 10) {
          setTimeout(function () { tidyDeleteOld(sessionId, attempt + 1, t, refresh) }, 800)
          return
        }
        // 删除失败不能一闪而过：新会话已经开好，旧会话还留着，必须让人看见。
        window.alert(t('tidyLeftover', { message: tidyMessage(result, t) }))
      }).catch(function (error) {
        console.warn('[dsh-project] tidy delete failed', error)
        window.alert(t('tidyLeftover', { message: tidyErrorText(error, t) }))
      })
    }

    /** 生成阶段独占：没有遮罩挡着，连点两次会各建一条新会话。 */
    var TIDY_PLANNING = false

    /** /tidy：生成 → 预览 → 落盘 → 换会话 → 删旧会话。 */
    function runTidy(session, workspace, t, refresh, services) {
      var sessionId = session && session.sessionId
      if (typeof sessionId !== 'string' || sessionId === '') return
      if (TIDY_PLANNING) {
        tidyToast(t('tidyBusy'))
        return
      }
      TIDY_PLANNING = true
      // 生成可能要几十秒，进度挂在输入框上方那条 dock 上，别把整页锁住。
      var ui = tidyBegin(sessionId)
      tidyRequest('/plugins/dsh-project/status/plan', { sessionId: sessionId }).then(function (result) {
        TIDY_PLANNING = false
        // 用户已经取消了：结果丢掉，别再弹预览。
        if (ui.isCancelled()) return
        ui.finish()
        runTidyFromPlan(sessionId, result, workspace, t, refresh, services)
      }).catch(function (error) {
        TIDY_PLANNING = false
        ui.finish()
        console.warn('[dsh-project] tidy plan failed', error)
        window.alert(t('tidyPlanFailed', { message: tidyErrorText(error, t) }))
      })
    }

    /**
     * 待办卡片上的整理：会话可能没在界面上打开，先用 using 把它拉活，
     * 在同一次持有里跑 plan，避免撞上“会话不在当前进程里”。
     */
    function runTodoTidy(todo, t, refresh, services) {
      var live = typeof services === 'function' ? services() : {}
      var sessions = live.sessions
      if (!sessions || typeof sessions.using !== 'function') {
        window.alert(t('todoSessionMissingHint'))
        return
      }
      if (TIDY_PLANNING) {
        tidyToast(t('tidyBusy'))
        return
      }
      TIDY_PLANNING = true
      var ui = tidyBegin(todo.sessionId)
      Promise.resolve(sessions.using(todo.sessionId, { source: 'controllerOperation' }, function (reference) {
        return Promise.resolve(reference.ready).then(function () {
          return tidyRequest('/plugins/dsh-project/status/plan', { sessionId: todo.sessionId })
        })
      })).then(function (result) {
        TIDY_PLANNING = false
        if (ui.isCancelled()) return
        ui.finish()
        runTidyFromPlan(todo.sessionId, result, null, t, refresh, services)
      }).catch(function (error) {
        TIDY_PLANNING = false
        ui.finish()
        console.warn('[dsh-project] todo tidy plan failed', error)
        window.alert(t('tidyPlanFailed', { message: tidyErrorText(error, t) }))
      })
    }

    /** plan 之后两套流程共用：待办换会话用草稿目录，普通会话用工作区。 */
    function runTidyFromPlan(sessionId, result, workspace, t, refresh, services) {
      if (!result.ok) {
        window.alert(t('tidyPlanFailed', { message: tidyMessage(result, t) }))
        return
      }
      var degraded = typeof result.data.degraded === 'string' ? result.data.degraded : ''
      // 模型没整理出干净状态（超时/截断/兜底）：照旧摆卡片，人看一眼再落盘，
      // 别把兜底摘要直接写死、旧会话还跟着删掉。
      if (degraded !== '') {
        tidyConfirmShow(sessionId, result.data, function (status, close) {
          tidyCommit(sessionId, result, status, workspace, t, refresh, services, close)
        }, result.data.compacted)
        return
      }
      // 正常整理：不再要人点确认，状态直接落进新会话并切过去。
      tidyCommit(sessionId, result, result.data.status, workspace, t, refresh, services, function () {})
    }

    /** 建新会话 → 写状态并继承 → 切过去 → 删旧会话。卡片确认和自动确认都走这里。 */
    function tidyCommit(sessionId, result, status, workspace, t, refresh, services, close) {
      // 先建新会话、拿到 id，再提交并继承，最后才删旧会话。
      // 顺序反了就会出现「新会话空白、旧会话已删」的空窗。
      var live = typeof services === 'function' ? services() : {}
      var sessions = live.sessions
      var todoId = typeof result.data.todoId === 'string' && result.data.todoId !== ''
        ? result.data.todoId
        : undefined
      var todoCwd = typeof result.data.todoCwd === 'string' ? result.data.todoCwd : ''
      var workspaceId = result.data.workspaceId !== undefined && result.data.workspaceId !== null
        ? result.data.workspaceId
        : tidyWorkspaceId(live.workspaces, sessionId)
      var target
      var hasWorkspace = typeof workspaceId === 'string' && workspaceId !== ''
      // 工作区优先：待办也开在自己的工作区里，新会话才不会又要求选文件夹。
      if (hasWorkspace) {
        target = { workspaceId: workspaceId }
      } else if (todoId !== undefined) {
        target = todoCwd !== '' ? { cwd: todoCwd } : undefined
      } else if (typeof result.data.cwd === 'string' && result.data.cwd !== '') {
        target = { cwd: result.data.cwd }
      }
      // 待办要工作区或自己的草稿目录；普通会话必须有工作区。缺一样就不建。
      var creatable = sessions && typeof sessions.create === 'function' && target !== undefined
        && (todoId !== undefined ? (hasWorkspace || todoCwd !== '') : hasWorkspace)
      if (!creatable) {
        close()
        console.warn('[dsh-project] tidy inheritance unavailable', {
          hasSessions: Boolean(sessions && typeof sessions.create === 'function'),
          todoId: todoId,
          workspaceId: workspaceId,
          planWorkspaceId: result.data.workspaceId,
        })
        window.alert(t('tidyNoWorkspace', {}))
        return
      }
      // 标题和状态都继承不上就不算整理成功：建出来的新会话一律回滚。
      var createdId
      sessions.create(target).then(function (newId) {
        createdId = newId
        return tidyListSession(sessions, newId).then(function () {
          return tidyRenameSession(sessions, newId, result.data.title)
        })
      }).then(function () {
        commitAndSwitch(createdId)
      }).catch(function (error) {
        close()
        console.warn('[dsh-project] tidy create failed', error)
        if (typeof createdId === 'string' && createdId !== '') {
          tidyRequest('/plugins/dsh-session-kit/delete', { sessionId: createdId }).catch(function () {})
        }
        window.alert(t('tidyCreateFailed', { message: tidyErrorText(error, t) }))
      })

      function commitAndSwitch(newId) {
        var payload = { sessionId: sessionId, newSessionId: newId, status: status }
        if (todoId !== undefined) payload.todoId = todoId
        tidyRequest('/plugins/dsh-project/status/commit', payload).then(function (committed) {
          close()
          if (!committed.ok) {
            // 新会话已经建出来但没写成，删掉它，别留一条空白会话。
            tidyRequest('/plugins/dsh-session-kit/delete', { sessionId: newId }).catch(function () {})
            window.alert(t('tidyCommitFailed', { message: tidyMessage(committed, t) }))
            return
          }
          // 状态已经写成，从这里起出错不能再删旧会话。
          // Host 已经把待办的归属会话换成新会话；客户端列表不跟着刷新的话，
          // 新会话会被「临时」分组认走，待办卡片还停在刚删掉的旧会话上。
          if (todoId !== undefined) void todoLoad()
          // 刚建出来的会话还没在客户端列表里，先刷新，否则切不过去。
          tidyListSession(sessions, newId).then(function () {
            try {
              if (workspace && typeof workspace.openSession === 'function') {
                workspace.openSession(newId)
              } else if (live.navigation && typeof live.navigation.openSession === 'function') {
                live.navigation.openSession(newId)
              } else if (live.workspace && typeof live.workspace.openSession === 'function') {
                live.workspace.openSession(newId)
              } else {
                throw new Error('uiWorkspace.openSession unavailable')
              }
            } catch (error) {
              console.warn('[dsh-project] tidy switch failed', error)
              if (typeof refresh === 'function') refresh()
              window.alert(t('tidySwitchFailed', { message: tidyErrorText(error, t) }))
              return
            }
            setTimeout(function () { tidyDeleteOld(sessionId, 0, t, refresh) }, 700)
            // 不往会话里补接续消息：摘要归状态面板和系统提示词，新会话保持干净。
            // commit 已经把归属会话换掉了，列表立刻刷新，别等删除结果。
            if (typeof refresh === 'function') refresh()
          })
        }).catch(function (error) {
          close()
          console.warn('[dsh-project] tidy commit failed', error)
          tidyRequest('/plugins/dsh-session-kit/delete', { sessionId: newId }).catch(function () {})
          window.alert(t('tidyCommitFailed', { message: tidyErrorText(error, t) }))
        })
      }
    }

    return {
      inject: ['slots'],
      apply: function (ctx) {
        var t = fallbackT
        try {
          var locale = ctx.get('locale')
          if (locale !== undefined) {
            ctx.effect(function () { return locale.register(NS, STRINGS) }, 'dsh-project: dictionaries')
            t = locale.bind(NS)
          }
        } catch {
          t = fallbackT
        }

        installStyles(ctx)

        ctx.effect(function () {
          return ctx.slots.inject('conversation.session.header.utilities', function () {
            return ctx.slots.register({
              name: 'conversation.session.header.utilities',
              id: 'project',
              order: 20,
              locale: NS,
            }, function (props) {
              return h(TriggerButton, Object.assign({}, props, { t: t }))
            })
          })
        }, 'dsh-project: header trigger')

        // 整理生成时的进度条：输入框上方，整宽，跟着会话走。
        ctx.effect(function () {
          return ctx.slots.inject('conversation.input.dock', function () {
            return ctx.slots.register({
              name: 'conversation.input.dock',
              id: 'project-tidy',
              order: 10,
              locale: NS,
            }, function (props) {
              return h(TidyDock, Object.assign({}, props, { t: t }))
            })
          })
        }, 'dsh-project: tidy progress dock')

        // 空白会话里的接续卡：同一个 dock，只在还没有消息时渲染。
        ctx.effect(function () {
          return ctx.slots.inject('conversation.input.dock', function () {
            return ctx.slots.register({
              name: 'conversation.input.dock',
              id: 'project-home',
              order: 20,
              locale: NS,
            }, function (props) {
              return h(HomeStatusCard, Object.assign({}, props, { t: t }))
            })
          })
        }, 'dsh-project: home status card')

        // 整理后直接进的普通会话：对话区顶部的接续卡。空了就自己撤，不影响别的会话。
        ctx.effect(function () {
          return ctx.slots.inject('conversation.hero.frame', function () {
            return ctx.slots.register({
              name: 'conversation.hero.frame',
              id: 'project-continue',
              order: 30,
            }, function (props) {
              return h(ContinueStrip, Object.assign({}, props, { t: t }))
            })
          })
        }, 'dsh-project: continuation strip')

        ctx.effect(function () {
          return ctx.slots.inject('shell.overlay', function () {
            return ctx.slots.register({
              name: 'shell.overlay',
              id: 'project',
              order: 20,
              locale: NS,
            }, function (props) {
              return h(ContextOverlay, Object.assign({}, props, { t: t }))
            })
          })
        }, 'dsh-project: panel overlay')

        // 待办模式：侧栏底部一个开关；打开时顶掉工作区浏览器，关掉就恢复。
        var todoBrowserDispose = null
        function todoServices() {
          return {
            sessions: ctx.get('sessions'),
            navigation: ctx.get('uiWorkspace'),
            workspaces: ctx.get('workspaces'),
          }
        }
        function mountTodoBrowser() {
          if (todoBrowserDispose !== null) return true
          var failed = false
          function giveUp(error) {
            failed = true
            console.warn('[dsh-project] todo browser mount failed', error)
            todoBrowserDispose = null
            todoSet({ mode: false })
            try { window.localStorage.setItem('dsh-project:todo-mode', '0') } catch { /* 隐私模式 */ }
          }
          // priority -1：比自带浏览器（0）低，single 槽按优先级只渲染一个，
          // 所以这里是「压住」而不是「抢同一格」。注销就把浏览器原样露回来。
          // 不要再声明 header.action：它由 ui-workspace 的浏览器条目声明，
          // 声明两次会抛 already declared，连带把浏览器注册也搞死。
          var dispose = ctx.slots.inject('sidebar.workspaces', function () {
            try {
              return ctx.slots.register({
                name: 'sidebar.workspaces',
                priority: -1,
                locale: NS,
              }, function (props) {
                return h(TodoBrowser, Object.assign({}, props, { t: t, services: todoServices }))
              })
            } catch (error) {
              giveUp(error)
              return function () {}
            }
          })
          // 插槽已经声明时 inject 同步执行，上面的 catch 跑在赋值之前；
          // 异步执行时 catch 自己会把 todoBrowserDispose 清掉。
          if (failed) {
            todoBrowserDispose = null
            return false
          }
          todoBrowserDispose = dispose
          return true
        }
        function unmountTodoBrowser() {
          if (todoBrowserDispose === null) return true
          todoBrowserDispose()
          todoBrowserDispose = null
          return true
        }
        TODO_MOUNT.on = mountTodoBrowser
        TODO_MOUNT.off = unmountTodoBrowser

        ctx.effect(function () {
          return ctx.slots.inject('sidebar.footer.action', function () {
            return ctx.slots.register({
              name: 'sidebar.footer.action',
              id: 'project-todos',
              order: 10,
              label: function () { return t('todoMode') },
              locale: NS,
            }, function (props) {
              return h(TodoToggle, Object.assign({}, props, { t: t }))
            })
          })
        }, 'dsh-project: todo toggle')

        // 标题本身就是下拉：替掉 workspace 浏览区的「工作区」文字。
        ctx.effect(function () {
          return ctx.slots.inject('sidebar.workspaces.header.label', function () {
            return ctx.slots.register({
              name: 'sidebar.workspaces.header.label',
              locale: NS,
            }, function (props) {
              return h(ViewLabel, Object.assign({}, props, { t: t }))
            })
          })
        }, 'dsh-project: view label')

        // 折叠成图标条时，标题不渲染，右下角给一个图标开关。
        // 没有 label 插槽的 dsh 版本会自动退回底部开关。
        ctx.effect(function () {
          return ctx.slots.inject('sidebar.workspaces.header.action', function () {
            return ctx.slots.register({
              name: 'sidebar.workspaces.header.action',
              // list 槽必须给 id，否则注册直接抛错，整个下拉都不会出现。
              id: 'project-view-switch',
              order: 20,
              locale: NS,
            }, function (props) {
              return h(TodoModeMenu, Object.assign({}, props, { t: t }))
            })
          })
        }, 'dsh-project: todo view menu')

        // 侧栏会话行上的「整理完成」标记：确认卡片只在那条会话里出现，
        // 人站在别处时靠这一行找到它，点进会话就能确认。
        ctx.effect(function () {
          return ctx.slots.inject('sidebar.session.row.trailing', function () {
            return ctx.slots.register({
              name: 'sidebar.session.row.trailing',
              id: 'project-tidy-badge',
              order: 10,
              locale: NS,
            }, function (props) {
              return h(TidySessionBadge, Object.assign({}, props, { t: t }))
            })
          })
        }, 'dsh-project: tidy badge')

        // 记住上次开着还是关着；刷新页面后模式不跳回工作区。
        try {
          if (window.localStorage.getItem('dsh-project:todo-mode') === '1') todoModeSet(true)
        } catch {
          // 隐私模式没有 localStorage
        }

        // /tidy：客户端命令，自己控制换会话和删旧会话。
        if (typeof ctx.inject !== 'function') return
        ctx.inject(['commandUi', 'uiWorkspace'], function (scope) {
          var commands = scope.get('commandUi')
          var navigation = scope.get('uiWorkspace')
          if (!commands || !navigation) return
          function refresh() {
            var sessions = ctx.get('sessions')
            if (sessions !== undefined && typeof sessions.refresh === 'function') void sessions.refresh()
          }
          scope.effect(function () {
            return commands.register({
              name: 'tidy',
              label: function () { return t('tidyLabel') },
              description: function () { return t('tidyDescription') },
              available: function () { return true },
              ui: {
                kind: 'action',
                run: function (session) {
                  runTidy(session, navigation, t, refresh, function () {
                    return { sessions: scope.get('sessions'), workspaces: scope.get('workspaces'), navigation: navigation }
                  })
                },
              },
            })
          }, 'dsh-project: /tidy')
        })

      },
    }
  },
})
