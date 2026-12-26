# 内核与 Multica 对照审查

状态：审查结论与已决定的迁移方案（2026-12-08）。迁移方案见第七节。本文记录 Align 内核各层哪些直接用了 Multica、哪些是 Align 自己写的，
以及要复用、要修、要删的部分。修复项完成后在各条后面标注，不另开新文档。

对照版本：

- 审查时 Align 固定的 Multica 版本是 `96607680`，比 Multica 最新提交落后 76 个提交。迁移后固定点是
  `49aeaac2`（2026-12-08，第 4 批）；现在唯一固定点是发布版 v0.17.4 `62f74502`
  （`third_party/multica/source.json`，2026-12-25 升级，旧切片已删除）。
- 部分文件头写的「Derived from Multica 00e24a8」，与现固定版本的对应关系记在 `third_party/multica/DERIVED.md`。

## 一、结论

1. **Align 直接调用这台电脑上已安装的 CLI，不经过任何沙箱。**
   - 用的是 `/opt/homebrew/bin/codex` 等可执行文件，以及用户自己的登录态：Codex 的 `auth.json` 以符号链接引用，Claude 读 `~/.claude`。
   - 2026-12-08 那次「发消息卡住」，是因为开发时从 Claude Code 的沙箱终端启动了应用，Host 继承了那个终端的代理变量。产品本身没有沙箱。
2. **Multica 分两半：**
   - **服务端：** Go 服务 + Postgres，负责 issue、评论、@ 提及、任务排队与认领、消息存储、WebSocket 推送。
   - **本机 daemon：** 驱动本机的 CLI。
3. **Align 是单机应用，没有服务端，所以只能直接复用 daemon 那一半里与服务端无关的部分。**
   - 已复用并在运行中使用的只有 Go 这一层：`pkg/agent`（各 CLI 的启动与输出解析）、`localworkspace`、`redact`、`taskfailure`、`skillbundle`，通过 `tooling/align-engine` 调用。
   - Multica 的 daemon 主循环 `internal/daemon/*` 和执行环境 `execenv/*` 依赖服务端，只作为来源记录保留（`//go:build ignore`），没有编译进来。
4. **因此，「一次运行怎么排队、超时、续接、存储、显示」这些都是 Align 自己写的 TypeScript。**
   - 一部分是必要的：Multica 的实现依赖服务端，不能照搬。
   - 另一部分是不该自己写的：Multica 在不依赖服务端的地方已经有现成实现，而 Align 写了一份更弱的，或写了两份。下文逐项列出。

## 二、一次发送经过的链路

```
界面 store.askCoordinator
 → Electron 预加载 → ipc host:call → RpcClient → Unix 套接字 JSON-RPC → HostSession → ProjectHost.say   （5 层纯转发）
 → Engine.say / #chatTurn / #turn                       Align 自写：分配 Run、排队、写状态
 → takeTurn → SessionPool → EngineSession               Align 自写：会话、续接、技能准备
 → align-engine（Go，JSON-RPC 子进程）                    Align 自写外壳
 → pkg/agent Backend.Execute                              Multica：启动 CLI、解析输出
 → 事件回传：emitMessage(Go) → projection.ts → tool-events.ts → RunStore
 → runEvent 推送 → useRunStream → vm-events / hooks.ts → 组件
```

一次运行的事实分散存放在这些地方：

- **内存：** RunStore、`#live`、`#queued`、Watchdogs 计时器。
- **SQLite 表：** `run`、`event`、`inbox`、`runtime_session`、遗留的 `session_by_run`。
- **文件：** `events.jsonl`、`native-turn.json`、`onboarding.json`、`.work` 里的任务状态。
- **Go 引擎内：** `nativeID`。
- **界面：** react-query 缓存。

## 三、分项对照

### 1. 启动 CLI 与运行

**Multica 的做法：**

- **找 CLI：** 先在 PATH 里找；找不到，再用用户的登录 shell 解析，同时处理 alias 和同名函数遮蔽，结果缓存 30 分钟（`internal/daemon/agents_probe.go`、`config.go:1426`）。代码注释专门说明了从 Dock 启动时 PATH 不全的问题。
- **独立配置目录：** 每个任务一个独立的 `CODEX_HOME`，`auth.json` 用符号链接，配置文件复制，并清理会让 Codex 拒绝启动的 `[[skills.config]]` 条目。
- **超时与看门狗：**

  | 项目 | 时长 |
  |---|---|
  | 空闲强制停止 | 2 小时，会识别工具正在执行，长构建不会被误杀 |
  | OpenCode 空闲 | 10 分钟 |
  | Codex 首轮无进展 | 60 秒 |
  | Codex 语义无活动 | 10 分钟 |
  | 握手 | 30 / 60 秒 |

- **进程清理：** 杀整个进程组，并设置 `WaitDelay`，防止残留进程把输出管道一直占着。

**Align 现状：**

- **找 CLI：** `runtime/binary.ts` 是自写的固定目录列表，外加 `/Applications`。没有登录 shell 解析，所以 nvm、fnm、mise 之类只在 `~/.zshrc` 里生效的路径找不到。
- **环境变量：** 不读取登录 shell 的环境，`~/.zshrc` 里的代理、API Key、`NODE_EXTRA_CA_CERTS` 从 Dock 启动时都拿不到。
  - 2026-12-08 已补上系统代理（`apps/desktop/src/main/network-env.ts`）：环境里没有代理变量时，取 macOS 系统代理传给 CLI。
- **超时：**
  - Codex 的 60 秒和 10 分钟来自 Multica 默认值。
  - **Claude 和 ACP 没有任何强制停止。** Align 自写的 `watchdog.ts` 在 30 分钟后只发一个「是不是卡住了」的提问，不会停止运行。4 小时墙钟只对派发运行生效，对话运行不生效。
- **进程清理：** Align 自写的 `process-group.ts` 加跨重启孤儿进程清扫，比 Multica 更完整，保留。

**问题与处理：**

| 项目 | 处理 | 规模 |
|---|---|---|
| Claude/ACP 卡住会无限期「运行中」 | 已由 daemon 负责（2026-12-08 核对）：`daemon.go` 的 `runIdleWatchdog` 对所有 provider 生效，默认 2 小时无消息强制停止（工具调用中按 `AgentToolWatchdog`）；Host 不设 `ALIGN_RUNTIME_AGENT_IDLE_WATCHDOG`。对话运行（`say`、恢复、监督唤醒）现在也和派发运行一样有 4 小时墙钟；daemon 进程意外退出时，Host 会结束它正在跑的任务。以下是旧方案：在引擎里接上 Multica 的空闲看门狗（`daemon.go` 的 `runIdleWatchdog` + `AgentToolWatchdog` 语义），对话运行也加墙钟；`watchdog.ts` 只保留提问提醒 | Go 约 200 行，中风险 |
| 找不到版本管理器装的 CLI | 移植 Multica 的登录 shell 解析，PATH 找不到时才调用，缓存 30 分钟 | Go 约 150 行 + TS 40 行，低风险 |
| 从 Dock 启动拿不到 shell 环境 | Align 自己做：启动 Host 前读取一次登录 shell 环境（带超时） | 约 60 行，中风险 |
| 已在运行的 Host 不会换环境 | 说明限制，或在环境变化时提示重启 Host | 小 |

### 2. MCP、技能与指令注入

**Multica 的做法：**

- **MCP：**
  - Claude 用 `--mcp-config` 临时文件。
  - Codex 在独立 `CODEX_HOME/config.toml` 里写一个托管的 `mcp_servers` 块。
  - ACP 在 `session/new` 里传 `mcpServers`。
- **技能：** 写进工作目录的 `.claude/skills` 等目录，并用清单文件记录，便于回滚。
- **指令：** 写进 CLAUDE.md 或 AGENTS.md 的标记块。
- **Agent 回调系统：** 通过 `multica` CLI（带 token 和服务地址）。没有给 Agent 的 MCP 服务。
- **全局配置：** 不改用户的全局配置。

**Align 现状：**

- **MCP 机制：** 与 Multica 一致，来自 Multica 的 Go 代码。
- **`pkg/alignenv`：** Align 在 Multica 目录里自写的一层，约 2,800 行。
  - `MaterializeRun` 是 Multica 执行环境的重写版。
  - `prepareIsolatedCodexHome` 是 Multica `prepareCodexHomeWithOpts` 的简化版，**缺少 `[[skills.config]]` 清理**。
- **Agent 调用 Align 的工具：** 走 Align 自写的 `AgentBridge`（本机 HTTP）加 `mcp-stdio.ts`，注入为名为 `align` 的 MCP 服务。Multica 没有对应的东西，保留。
- **内置技能：** 6 个，在 `resources/skills/`。`align` 技能和命令说明由 `contracts/src/align-skill.ts` 与 `command-guide.ts` 从同一张命令表生成。
- **技能库与导入：** `skill/library.ts`、`sources.ts`、`skill-tree.ts` 用 Node 重写了 Multica 服务端的导入逻辑（服务端那部分没有引入）。技能元数据和路径校验在 TS 和 Go 里各做一遍。
- **`codex-home/config.toml` 有 90KB：** 原因是原样复制了用户自己的 `~/.codex/config.toml`，里面有 612 条测试残留的 `[projects."/private/var/…"]` 信任记录。

**问题与处理：**

| 项目 | 处理 | 规模 |
|---|---|---|
| 缺少 `[[skills.config]]` 清理，可能让 Codex 拒绝启动 | 移植 Multica 的 `codex_skill_strip.go` | 小，需要真实 CLI 测试 |
| 用户的 `hooks.json`（50 个钩子）和 `AGENTS.md` 被带进 Align 的运行 | 从 `codexHomeFiles` 去掉，或做成可选 | 小 |
| `ALIGN_TOKEN` 明文写在持久的 `config.toml` 里 | 改为通过环境变量传，或运行结束后清除 | 小 |
| 复制的配置里带着 `[projects.*]` 残留 | 复制时剔除 | 小 |
| 技能元数据和路径校验在 TS、Go 各一遍 | TS 改为调用引擎的 `loadSkill` | 约 100 行，低风险 |
| 部分文件写的来源版本是 00e24a8，与固定版本不一致 | 按固定版本重新对齐，或在来源记录中写清 | 文档 |
| Codex 技能写进工作目录的 `AGENTS.md`（改用户仓库文件，可回滚） | 与 Multica 一致改为写入技能目录，需确认 Codex 是否支持 | 中 |

### 3. Agent 之间怎么协作、怎么调用本机 Agent

**Multica 的做法：** 协作总线是 issue 和评论，全部依赖服务端和 Postgres。

- **委派：** 用 `multica issue assign` 把 issue 指派给另一个 Agent，即会开始一次运行。
- **互相通知：** 在评论里写 `[@名字](mention://agent/<id>)` 会让那个 Agent 运行一次。
- **任务调度：** 服务端把任务排进 `agent_task_queue`，daemon 轮询认领，WebSocket 唤醒。
- **询问人：** 没有阻塞式的「问人」。daemon 无界面，靠 @ 人或通知。

**Align 现状：** 全部是自写的 `coordination/`。

- **委派：** `task.dispatch` 或 `host.dispatch`；任务没有负责人时，生成「请分配」收件箱项。
- **互发消息：** `task.send` 把话写进目标任务的时间线，并唤醒负责人；`--wait` 会等对方停下。
  - 普通 Agent 之间不能直接对话。
  - 每次运行最多发 20 次。
- **共享看板：** `board.post/read/claim`，类型有进度、决定、阻塞、交接、摘要。
- **问人：** `task.ask` 阻塞并进入收件箱，运行状态变成「等你处理」，`resolveInbox` 回答。这一点比 Multica 好，因为 Align 有本机界面。
- **排队：** 进程内的 `RunQueue`，不轮询。
- **人调用某个 Agent：** `host.say({agentId})`。输入框里的 `@` 只是引用选择器，不会触发运行。

**结论：** 这一层保留 Align 自己的实现是对的。照搬 Multica 等于引入它的服务端和数据库。

**问题与处理：**

| 项目 | 处理 | 规模 |
|---|---|---|
| 派发防重复只靠次数上限 | 加防重复派发与循环检测（已交接或运行中的任务不再派发） | 约 50 行 |
| 协作规则文字 | 参考 Multica `runtime_config_sections.go` 的规则改写 `prompt/runtime.md`：指派前看当前负责人和历史；状态如实；无谓提及会浪费一次运行 | 文字，小 |
| Host 崩溃时队列里的运行丢失 | 见第四节 | — |

### 4. 消息格式与界面渲染

**Multica 的做法：**

- **统一消息：** 各 CLI 的输出先由 Go 解析器统一成 `agent.Message`，共 7 种：文字、思考、工具调用、工具结果、状态、错误、日志。
- **上报：** daemon 把连续的文字合并，分配序号，重新映射 call id，每 500 毫秒批量上报。
- **存储与推送：** 服务端存进 `task_message` 表，通过 WebSocket 推送。
- **界面：** `packages/views/common/task-transcript/` 渲染。其中 `build-steps.ts` 按 call id 配对工具调用和结果，并折叠连续的同名工具调用。

**Align 现状：**

- **解析器：** 用的是 Multica 的，另外加了上下文用量、文件 diff 两种。
- **之后的链路全是自写，转换层次多：**
  1. Go `emitMessage`
  2. `projection.ts`（用正则重新判断工具类别，重新计算 diff 行数）
  3. `tool-events.ts`（配对工具调用与结果，输出截到 4096 字符）
  4. `RunStore` 写三份：内存、SQLite、jsonl
  5. `useRunStream`（用 JSON 字符串去重）
  6. `vm-events.ts` 的 `toEvents`
  7. `store/hooks.ts` 的 `useCoordinatorEvents`：**和第 6 步重复实现了**工具折叠与「问人」处理；`store/onboarding.ts` 是第三处调用
  8. 组件
- **未使用的副本：** 引入的 Multica `packages/core` 没有被任何代码使用；Multica 的 `packages/views` 没有引入。

**问题与处理：**

| 项目 | 处理 | 规模 |
|---|---|---|
| 引擎的 `error` 事件被压成 `progress`，界面只能从结尾文字猜是否失败 | 契约中加 `error` 类型，`projection.ts` 透传，界面用同一张错误卡 | 小 |
| `toEvents` 与 `useCoordinatorEvents` 两套转换；两套错误卡 | 合成一套 | 约 1 天，低风险 |
| 输出被截断没有标记 | 加 `truncated` 字段，界面显示「已截断」 | 小 |
| 文字逐块存储，没有合并；内存上限 5000 条、界面上限 2000 条，长运行会被截断 | 在引擎里合并连续文字（参考 Multica daemon 的做法） | 中 |
| 工具类别在 TS 里用正则重判 | 由 Go 侧直接给出类别 | 中，工具种类继续增加时再做 |
| JSON 字符串去重会吞掉两条完全相同的真实事件 | 改用序号去重 | 小 |
| 计划/待办（TodoWrite、Codex `update_plan`）两边都没显示 | 另立需求 | — |

## 四、同一事实多处存放（需要手工同步的地方）

| 事实 | 存放位置 | 风险 | 状态 |
|---|---|---|---|
| 首次引导中运行的结果 | `onboarding.json` 的快照 + 真实运行记录 | 快照里的「运行中」压过了真实结果；刷新失败一次就不再重试，界面一直显示运行中。Mock 后端行为不同，测试测不出来 | 已修（2026-12-08）：快照没记录结束时以真实运行为准；刷新失败会重试 |
| 运行结果 | `run.outcome` + 状态事件 | 分别写入；对话运行把 `outcome` 当作每一轮的状态反复改写 | 待处理 |
| 任务状态 | `.work` + 运行结果 | 约 10 处直接写，同步失败被静默吞掉 | 待处理 |
| 事件 | 内存 + SQLite + jsonl | jsonl 写失败被静默忽略 | 待处理 |
| 会话 ID | `runtime_session`、`native-turn.json`、Go 引擎、遗留表 | 4 份 | 待处理 |
| 运行中补发的消息 | 时间线已写入，投递只存在内存 `#queued` | 这一轮失败或 Host 重启后，界面显示已发，但实际没有发出 | 部分已修（2026-12-08）：turn 结束前 daemon 没来得及领取的补发文字现在退回并作为下一轮发出；运行结束、停止、超时或 Host 关闭时仍未送达的，会在时间线上写明并列出原文。Host 崩溃（非正常关闭）时内存队列仍会丢，没有持久化 |
| 换 CLI 后 Agent 的配置 | 合并规则会把模型和权限清空；权限为空即只读 | Agent 换 CLI 后静默变成只读 | 已修（2026-12-08）：换到新 CLI 的默认模型，权限保持同样的含义 |

## 五、纯转发与兼容残留

- **纯转发：** 预加载、`host-ipc`、`RpcClient`、`HostSession.forwardCalls`、`ProjectHost.say`、`project-callbacks.ts`，共至少 5 层没有逻辑的转发。其中 `project-callbacks` 会丢掉 `say` 的参数 `TurnOptions`。
  - 进程边界（渲染进程 → 主进程 → Host 进程）必须保留。
  - 进程内部的转发层可以合并。
- **永远走不到的分支：** `session.ts` 里处理 `process_exit`（引擎从不发这个事件）；`AllowLoginShell` 从未被设置。
- **兼容路径：**
  - `store/legacy.ts`、`session_by_run`、`event-compat.ts`；
  - 目录里的 `multica:*` 别名、`retiredSessionDrivers`；
  - 界面的 `importOnboarding`。

  按 AGENTS.md「不保留兼容路径」的规则，应逐一删除。

## 六、处理顺序

1. **会直接让人觉得「卡住」或「丢消息」：**
   1. Claude/ACP 空闲强制停止，对话运行加墙钟；
   2. 补发消息持久化，失败时明确告诉用户；
   3. 引擎 `error` 事件透传到界面。
2. **从 Dock 启动时的环境：** 登录 shell 解析 CLI 路径和环境变量（移植 Multica），`CODEX_HOME` 清理（skills.config、hooks、token、projects 残留）。
3. **去重：**
   - 合并两套界面事件转换和两张错误卡；
   - 运行结果、任务状态、会话 ID 收敛到一个主记录；
   - 删除兼容路径和走不到的分支。
4. **来源记录：** 按固定版本统一 `Derived from` 标注，评估同步 Multica 最新的 76 个提交（重点是 `codex.go`、`claude.go`、`agents_probe.go`、`codex_home.go`）。

已于 2026-12-08 修复：系统代理传给 CLI；首次引导中运行状态的快照与真实运行不一致；换 CLI 后配置被清空。

## 七、迁移方案（2026-12-08 已决定）

### 决定

1. **运行 Multica daemon，只在构建时打最小补丁。** 源码 `third_party/multica/<提交>/` 保持原样；构建脚本复制后套用 `third_party/multica/patches/` 并做一次字符串改名，产出 `align-runtime`（2026-12-08 补充决定，见下文「品牌与补丁」）。Host 扮演它的服务端，只实现 daemon 和附件命令调用的接口。以下全部由 Multica 负责：找 CLI、环境变量、技能/MCP/指令注入、codex 配置目录、看门狗、消息合并、会话续接、进程清理、工作树。
2. **权限用 Multica 的方式。** CLI 全自动运行：Claude 用 `bypassPermissions`，Codex 自动批准。隔离靠工作目录；派发工作在独立工作树里运行。需要问人时走 Align 的提问工具，这属于业务逻辑。去掉四种权限模式、审批卡片，以及我们在 Multica 代码上打的补丁。
3. **Align 只做免费开源发行。** 按 Multica 许可证可以嵌入；保留它要求的署名（NOTICE、关于页）。将来如果商业发行，需要先取得 Multica 的商业许可（许可证第 1a 条）。

### 可行性验证（spike）

- 从 Multica 上游源码编译出 `multica`（28 MB），不需要 Postgres 或服务端。
- 写了一个约 80 行的 Node 程序冒充服务端，跑真实 daemon：

  | CLI | 耗时 | 结果 |
  | --- | --- | --- |
  | Claude Code | 9 秒 | 在仓库里建了文件，回复完成 |
  | Codex | 40 秒 | 在仓库里建了文件，回复完成 |

  全链路都走通了：认领任务、流式消息、上报会话 ID、完成。注入到仓库的指令文件在运行结束后由 daemon 清理。
- 原版 daemon 的配置只能放在 `~/.multica/profiles/<名字>/`。补丁 0001 加了 `ALIGN_RUNTIME_HOME`，Host 设为 `<stateDir>/runtime`，家目录下不再写任何东西。
- **Multica 注入给 Agent 的说明会让 Agent 调用 `multica` 命令。** spike 中 Codex 主动执行了 `multica attachment upload`，请求打到 Host 的 `/api/upload-file`。Host 需要实现这类 Agent 回调接口（见「Agent 回调」）。

### Host 要实现的 daemon 接口

**必需：**

- `GET /api/daemon/workspaces`：返回一个固定工作区。
- `POST /api/daemon/register`：记录 daemon_id，为每种 CLI 分配稳定的 runtime id；daemon 上报的 CLI 列表和版本就是 Align 的「已安装 CLI」。
- `POST /api/daemon/heartbeat`：通过 `pending_model_list` 让 daemon 回报各 CLI 的模型列表，通过
  `pending_local_skills` 要本机技能与 MCP 清单。v0.16.1 起 daemon 每轮只发一次批量心跳
  （`runtime_ids`），Host 按请求顺序为每个不同的 runtime 回一条 ack（`{status, runtimes: [...]}`）；不认识的
  runtime 回 `runtime_gone`，daemon 会重新登记。单个 runtime 的旧格式照样回答，不认识的回 404
  `runtime not found`。不回 `next_heartbeat_ms`：daemon 会把它抬到至少 15 秒，而 Host 的请求要随 2 秒的心跳下发。
- 模型列表结果：空列表或失败不当作该 CLI 的目录，隔 1、2、4 秒再要，最多 3 次；CLI 声明不支持选模型
  （`supported: false`）或重试用完就按已有结果定下。
- 任务相关：
  - `POST /api/daemon/tasks/claim`
  - `.../start`：返回 `supplement_capability`，开启运行中补发消息
  - `.../messages`
  - `.../session`
  - `.../usage`
  - `GET .../status`：用来取消
  - `.../complete`
  - `.../fail`
  - `.../cancel-ack`
  - `.../process-cleanup-confirmed`：回 `{"confirmed": false}`。Multica 服务端在清理未确认的运行之后会挡住
    同一 Agent 的后续运行，确认后解除；Align 没有这道闸，所以没有可解除的，回 200 也让 daemon 停止重试。
  - `.../supplements/claim` 和 `.../ack`
  - `POST /api/daemon/runtimes/{id}/recover-orphans`：把上次进程留下的运行标为中断。

**其他 `/api/daemon/**`：** 返回 200 `{}`，对下面这些 v0.17.4 新增的调用就是正确答案：
`runtimes/{id}/cli-tools`、`runtimes/{id}/rate-limits`、`tasks/{id}/rate-limits`（只上报，Align 不用）；
`runtimes/{id}/github-star/claim`（没有请求）；`workspaces/{id}/gc-check`（GC 关闭，不会调用）；
`workspaces/{id}/github/repo-token`（`managed: false`：Align 没有 GitHub App 令牌）、`github/local-prs`
（没有 PR 要同步）、`github/sync-prs`。`start` 回复里不带 `process_cleanup_capability` 与
`start_progress_published`，`messages` 与 `environments` 不带 `flush_interval_ms` / `changes_only`，daemon
按旧服务端处理。工作区设置为空，所以 Git 身份是 `host` 模式：任务 PATH 里的 `gh` 垫片（`.align-runtime-shims/gh`，
经 daemon 自己的 `/repo/gh-auth`）直接用这台电脑上用户自己的 `gh` 登录，不向 Host 要令牌。

**v0.17.4 中 Align 想要的修复与 Host 的关系：** ACP 的提问（Kimi Code 的 `AskUserQuestion` 等，借
`session/request_permission` 发出）不再自动选第一项，daemon 选 CLI 提供的「跳过」或回协议错误，Agent 读作没有回答
（`786db5233`）；这条路不经过服务端，也没有新的任务消息类型，Host 无需回答，需要问人仍走 Align 的提问工具。
ACP 因拒答或达到 token 上限停止的运行报 `fail`（`bed16459e`），Host 的 `fail` 处理不变。运行结束和 daemon 崩溃后
停止运行起的进程（`1f0f48150`、清理确认）在 daemon 内完成，只多了上面的 `process-cleanup-confirmed`。Claude
后台任务等待与 Codex `persistent` 强度不受 2 小时静默看门狗影响也都在 daemon 内。daemon 新增的 `notice`
消息在上报前已变成 `text`。启动 daemon 时关闭自动更新和 GC（`--no-auto-update --no-auto-reload`，`ALIGN_RUNTIME_GC_ENABLED=false`），并设 `ALIGN_RUNTIME_EMBEDDED=1`、`ALIGN_RUNTIME_HOME`；工作区根目录是 `<stateDir>/agent-workspaces`。register 回复 `settings.co_authored_by_enabled=false`。

**附件（Agent 用任务自己的 `auth_token` 调用）：**

- `GET /api/attachments/{id}` → `cli.AttachmentResponse`（`download_url` 指向下一条）；`GET /api/attachments/{id}/content` → 文件字节。只给同一 `chat_session_id` 的任务。
- `POST /api/upload-file`（multipart：`file`、`task_id`）→ 文件存进运行目录 `runs/<id>/files/`，时间线出 `file` 事件。

**WebSocket 唤醒：** 第一阶段先用 1 秒轮询，以后再加。Host 不提供 `/api/daemon/ws`，daemon 连不上就走 HTTP 心跳
（`reason: ws_disconnected`），所以 WebSocket 心跳 ack 的变化与 Host 无关。

### 概念对应

| Align | Multica daemon 任务 |
| --- | --- |
| 与总负责/智能体的一次对话轮 | 对话任务：`chat_session_id` = Align 会话 ID，`chat_message` = 用户的话，续接用 `prior_session_id` / `prior_work_dir` |
| 派发一项工作 | 对话任务，`project_resources` 指向本机仓库，`execution_mode: "worktree"`。daemon 建工作树，完成时返回 `branch_name`，交给 Align 审查合入 |
| 总负责在仓库里直接工作 | `execution_mode: "in_place"` |
| 运行中补发、调整方向 | supplements（daemon 每 5 秒取一次，注入当前轮） |
| 停止 | `/status` 返回 `cancelled`（5 秒内生效） |
| Agent 的模型、强度、档位 | `agent.model`、`thinking_level`、`service_tier` |
| Align 的角色提示词 | `agent.instructions`（daemon 写入 CLAUDE.md / AGENTS.md 标记块） |
| Align 内置技能和绑定技能 | `agent.skills`（随任务内联，daemon 写入各 CLI 的技能目录） |
| Align 自己的工具（看板、任务、提问…） | `agent.mcp_config` 里的 `align` MCP 服务（保留 AgentBridge）+ 用户绑定的 MCP |
| 运行事件 | daemon 上报的 TaskMessage（text / thinking / tool_use / tool_result / error），Host 只做一次转换成时间线事件 |

### Agent 回调

嵌入模式（补丁 0002）下，对话任务的说明只有 Align 给的指令、技能清单和附件命令（`"$ALIGN_RUNTIME_CLI_PATH" attachment download|upload`）；每轮提示只有用户的话和附件清单。

- **已实现：** 附件下载、上传（见上文「附件」）。人附带的图片和文件复制进运行目录、作为 `chat_message_attachments` 交给 Agent。
- **其他命令：** 返回明确的「不支持」错误。

### 品牌与补丁（2026-12-08）

用户和 Agent 看不到 Multica 的名字；只在 README / NOTICE 致谢（Multica License 1c）。改动全部在构建时完成，逐条记在 `third_party/multica/PATCHES.md`：补丁 0001（配置根目录）、0002（嵌入式对话说明和提示），以及对 Go 字符串字面量的机械改名（`MULTICA_`→`ALIGN_RUNTIME_`、`refs/multica/`→`refs/align/`、提交信息 `multica:`→`align:`、其余 `multica`/`Multica`）。Host 的日志标签是 `[runtime]`，转发的错误和日志里残留的产品名会被替换。

### 删除清单

| 代码 | 说明 | 状态 |
| --- | --- | --- |
| `tooling/align-engine`（约 2,700 行 Go） | 由 daemon 取代 | 已删（第 4 批，含构建脚本、打包资源与来源校验测试） |
| `third_party/multica/.../pkg/alignenv`（约 3,800 行，Align 自写） | 由 daemon 的 execenv 取代 | 已删（整个 `96607680` 切片） |
| 我们在 `pkg/agent` 上打的补丁 | 权限/提问回调等，改为不改动的上游源码 | 已删（同上） |
| `packages/real-host/src/runtime/**`（约 6,800 行） | 找 CLI、探测、引擎会话、事件投影、进程组、权限模式；`catalog` 只保留界面需要的名称和图标 | 已删引擎、发现、探测、能力矩阵、权限模式、别名；剩 CLI 目录、Registry、设置页信息和共用工具（约 1,300 行） |
| `coordination/engine` 里的 `sessions.ts`、`turn.ts`、`watchdog.ts` 的强制部分、`recover.ts` 的进程部分 | 由 daemon 负责 | `sessions.ts`/`turn.ts` 已去掉引擎专用字段、失败分类重试与权限回调；看门狗与恢复的业务部分保留 |
| 界面：权限模式选择、审批卡片、`permission` 字段 | 去掉 | 界面与 contracts 类型由界面工作流处理 |
| 兼容路径 | `event-compat.ts`、`session_by_run`、`store/legacy.ts`、`multica:*` 别名等 | 已删；旧表和列留在磁盘上，不再读取 |

**保留（业务逻辑）：**

- `coordination` 里的派发、提案、看板、`task.send`、提问、审查、队列策略；
- AgentBridge 和 `align` MCP；
- `.work` 文件；
- 首次引导；
- 界面。

### 分批

每批结束都要跑完测试，并在真实应用里发一条消息走通。

1. **接入：**
   - 把 Multica 服务端 Go 源码（不含 `ee/`）按最新提交引入 `third_party/multica/<提交>/`，附来源记录，桌面端构建改为编译 `multica`。
   - Host 新增 daemon 服务端（`packages/real-host/src/daemon/`）和 daemon 进程管理（随 Host 启停，带系统代理环境变量）。
   - 与总负责的对话改走 daemon。
   - 验收：真实应用里发消息、停止、运行中补发都能走通。
2. **派发与审查：** 派发工作用工作树模式；分支交给审查；续接；Host 重启后的恢复。
3. **配置：** 技能、MCP、角色提示词改由任务字段下发；CLI 列表和模型列表来自 daemon；去掉权限模式和审批。
4. **删除：** 删除清单里的代码和兼容路径；界面只留一套事件转换和一张错误卡。
   - Host 侧已完成（2026-12-08）：引擎、旧切片与兼容路径已删；`oneshot:pi` 也走 daemon；CLI 状态、版本、
     模型与本机技能/MCP 清单都来自 daemon；审查检出的恢复与清理改用普通 git；测试改用说同一协议的假 daemon。
   - 同批修复：项目记录不随 Agent 分支走（审查层不再改写分支，合入时主项目的 `.work` 生效）；daemon 上报的
     工作目录随会话持久化，Host 重启后续接带 `prior_work_dir`。
   - 界面侧（事件转换、错误卡、权限字段）由界面工作流完成。
5. **文档与发布：** 改写 `.work/modules/runtime.md`；更新架构总纲、NOTICE 和关于页的署名；打包测试。
