# dsh-project

给 dsh Web 加一层「项目」：一份稳定的工作区上下文，一份可整理的项目状态，一个把会话收尾的动作（`/tidy`）。

| 层 | 文件 | 谁写 | 作用 |
| --- | --- | --- | --- |
| 上下文 | `<workspace>/.dsh/context.md` | 人 | 稳定背景：这是什么、要交付什么、边界在哪 |
| 状态 | `<session cwd>/.dsh/status/<sessionId>.json` | `/tidy` | 动态进展：目标、当前、在做、待办、决策、规则、下一步 |
| 待办 | `~/.dsh/dsh-project/todos/<id>.json` | 用户 + `/tidy` | 一个工作项：标题、状态、会话、文件范围 |
| 动作 | — | 用户 | `/tidy` 整理当前会话，换到新会话，删旧会话 |

状态严格按会话存，一条会话一份 `<sessionId>.json`。读不到就是没有，不回退到别的会话，
也不共用工作区里的上一份。

两份都注册成系统提示词：上下文是 `workspace:context`（order 100），状态是 `project:status`
（order 120）。会话一开就带着项目背景和上次整理的结果，不用重新交代。

## 界面

会话头部右侧的项目名按钮，打开右侧面板。两个标签：

- **编辑**：改 `context.md`，按节显示填写进度，带内容哈希冲突检测和原子写入。
- **状态**：只读展示当前会话的 status，附刷新。

预览注入的文本走工具栏的眼睛图标，不占常驻位置。

## /tidy

```
/tidy → 生成状态 → 预览（有上一版就只列改动，可切 JSON 编辑）→ 确认
      → 建新会话 → 刷新列表 → 沿用旧标题 → 写两份状态 → 切过去 → 补一句接续 → 删旧会话
```

顺序是有意排的。先建会话拿到 id，提交时把状态同时写给旧会话和新会话，最后才删旧会话；
反过来就会出现「新会话空白、旧会话已删」的空窗。

新会话沿用旧会话的标题，切换后自动补一条接续消息：上半段是模型写的一百多字摘要（上一轮在做什么、
得出了什么结论），下半段是「待命，不要开工」。人看完就知道之前聊到哪，模型也不会自己先动。

摘要每次重新生成，不沿用上一版，避免带走过期结论。

任何一步失败都停在原地：

| 失败点 | 结果 |
| --- | --- |
| 生成失败 / 超时 | 不建会话、不写状态、不删旧会话 |
| 建会话失败 | 同上 |
| 改名失败 | 回滚新会话，状态和旧会话都没动 |
| 写状态失败 | 回滚新会话，旧会话还在 |
| 切换失败 | 状态已写进新会话，只提示没切过去，旧会话保留 |
| 删旧会话失败 | 弹窗说明原因，新会话照常可用 |

`commit` 必须带新会话 id，没有继承就不写。删除调用 `dsh-session-delete` 的
`sessionPurge`，本插件不碰会话日志。

## 待办模式

侧栏底部有个「待办」开关。打开后，工作区列表换成待办列表；关掉恢复原样，开关状态存在
`localStorage`。

每条待办是一个工作项，不绑工作目录。它自己带两样东西：

- 一个草稿目录 `<todoDir>/<id>/work`，当会话 cwd，只作沙箱边界；
- 一份文件范围，绝对路径数组，文件或目录都行。

新建时填标题和范围（范围可以先空着），插件建一个会话绑上去。卡片上的「整理」走和
`/tidy` 同一条流程：生成状态、换新会话、旧会话删掉，待办本身不变，范围跟着继承。模型
整理时能补范围，预览里也可以手动改。

会话活着时，范围里的每个目录通过 `ctx.sandboxPolicy.registerWritableRoot` 注册成会话的
可写根。DSH 按目录授权，文件条目按父目录算。换会话、重启之后授权会丢，下次组装提示词
或 commit 时补回来。

「关闭」把待办标成 done，然后删掉当前会话。记录留在已完成里，可以展开看。会话被外部
删掉时，卡片显示「会话不存在」，点「重开」用草稿目录再建一条并绑回去。

## 路由

| 路由 | 作用 |
| --- | --- |
| `POST /plugins/dsh-project/status/plan` | 读当前会话，调模型生成状态，不落盘 |
| `POST /plugins/dsh-project/status/commit` | 校验并原子写入状态，同时写给新旧两条会话 |
| `POST /plugins/dsh-project/status/read` | 读回当前状态，给面板用 |
| `POST /plugins/dsh-project/todos/list` | 列出全部待办 |
| `POST /plugins/dsh-project/todos/prepare` | 生成待办 id 和草稿目录 |
| `POST /plugins/dsh-project/todos/create` | 建待办并绑定会话 |
| `POST /plugins/dsh-project/todos/bind` | 会话丢了以后重新绑定 |
| `POST /plugins/dsh-project/todos/close` | 标记完成 |
| `GET/POST /plugins/dsh-project/context` | 读写上下文 |
| `GET /plugins/dsh-project/preview` | 预览注入文本 |
| `GET /plugins/dsh-project/open` | 用系统应用打开上下文文件 |

## 配置

```yaml
- id: dsh-project
  name: dsh-project
  config:
    file: .dsh/context.md        # 相对工作区根
    maxChars: 12000              # 上下文注入上限（字符）
    statusDir: .dsh/status       # 相对会话 cwd，一会话一份
    todoDir: /Users/you/.dsh/dsh-project/todos  # 待办全局目录（绝对路径）
    maxSourceChars: 160000       # 送去模型整理的对话上限
    maxTokens: 8192              # 整理输出上限，推理占用输出额度，留足
    timeoutMs: 120000            # 模型调用超时，超时按失败处理，不写盘
```

## 安装

```bash
dsh plugin --profile web add "github:DSH43/dsh-project#main"
```

本地开发用路径：

```bash
dsh plugin --profile web add "file:/Users/leeo/Documents/workspace-ds/plugin/dsh-project"
```

改完重启一次 `dsh web`。客户端模块在 Host 启动时读进内存，刷新页面不够。

## 依赖

- 删旧会话：需要 [`dsh-session-delete`](https://github.com/DSH43/dsh-session-delete)。
- 没装也能用：照样写状态、建会话、切过去，只是删旧会话那步会弹窗提示失败。

## 开发

```sh
node test-context.mjs   # 上下文解析、渲染、读写冲突
node test-host.mjs      # 上下文路由和提示词注入
node test-client.mjs    # 客户端注册、面板、样式约束
node test-status.mjs    # 状态生成、落盘、读回、提示词
```

## License

MIT