# Agent 接入

让用户已经安装并登录的外部 CLI 跑 Align 的工作，并把它真实做了什么交回 Host。CLI 的模型循环、账户、
原生会话和权限设置继续由 CLI 自己管理；把 CLI 跑起来的那一层完全使用 Multica 的 daemon。

## 1. 谁负责什么

| 层 | 负责 | 位置 |
| --- | --- | --- |
| Multica daemon（原样编译，不改代码） | 找 CLI 与版本、模型列表、CLI 自带的技能和 MCP、环境与 codex home、注入技能/MCP/指令、工作树、看门狗、消息合并、会话续接、补发消息、进程清理 | `third_party/multica/<提交>/server`（v0.17.4 `62f74502`），加 `patches/` 构建为 `align-runtime`，由 Host 随自身启停 |
| Host 的 daemon 服务端 | 扮演 Multica 服务端：登记 daemon 与 CLI、发任务、收消息/会话/结果、取消、补发、批量心跳里的模型列表与本机技能清单请求（空的模型列表限次重试），接口清单见 `.work/project/kernel-audit.md` §7 | [daemon/hub.ts](../../packages/real-host/src/daemon/hub.ts) |
| Host 的运行时 | 一个 Align 回合 = 一个 daemon 对话任务；把消息一次性转换为时间线事件 | [daemon/runtime.ts](../../packages/real-host/src/daemon/runtime.ts)、[daemon/messages.ts](../../packages/real-host/src/daemon/messages.ts) |
| Align 业务层 | 派发、提案、看板、提问工具（`align` MCP）、审查与合入、项目记录、会话作用域 | `packages/real-host/src/coordination`、`src/workspace` |

`runtime/` 只剩业务层需要的部分：CLI 目录（Align 的 runtime id ↔ Multica provider id，名称与种类，
[runtime/catalog.ts](../../packages/real-host/src/runtime/catalog.ts)）、`RuntimeRegistry`、设置页的
`RuntimeInfoStore`、每个 CLI 的用户环境变量、Agent 凭据引用解析，以及 MCP 探测、开发服务器和日志共用的
进程组、JSON-RPC 与脱敏工具。

## 2. 一次回合

- 对话：`chat_session_id` 取自 Agent × 会话作用域的稳定 UUID，`chat_message` 是本轮提示，指令进
  `agent.instructions`，技能内联进 `agent.skills`，`align` MCP 与 Agent 绑定的 MCP 进 `agent.mcp_config`
  （HTTP 头在这里由环境引用解析出值，值不写入任何文件），模型、强度、档位与用户为该 CLI 设置的变量、Agent
  凭据随任务下发。CLI 自己配置的 MCP 由 daemon 合并在下面，Align 不再启动它们，也无法逐个排除。
- 派发：`execution_mode: "worktree"`。daemon 在自己的工作树里跑，交回分支；Align 把分支检出到
  `.align-worktrees/<任务>` 供审查、预览和检查。在仓库里直接工作用 `in_place`。
- 续接：daemon 上报的 provider 会话与工作目录按 Agent × 作用域 × runtime 存在 `runtime_session`
  （`work_dir` 列），下一回合带 `prior_session_id` 与 `prior_work_dir`，Host 重启后照样续上。
- 运行中补发走 daemon 的 supplements；没能注入的文字作为下一回合输入。停止通过任务状态 `cancelled`。
- 权限：CLI 全自动运行（Multica 的方式），隔离靠工作目录与工作树；需要问人时走 Align 的提问工具。
- 时间线里的文本、工具调用与结果、思考和错误来自 daemon 的 TaskMessage；Agent 凭据与运行令牌在入库前脱敏。

## 3. 项目记录不随 Agent 分支走

`.work` 下受管路径是主项目的。daemon 的工作树从用户目录快照开始，分支上可能带着当时未提交的 `.work`，
下一轮又把用户之后的修改重放到同一分支上。所以审查层不改写 Agent 分支：同步目标分支时受管路径两边都改了就保留
分支自己的版本，审查的文件列表不含受管路径，受检树与合入结果里受管路径一律取主项目的版本（主项目里未提交的
`.work` 原样保留）。见 [verification.ts](../../packages/real-host/src/coordination/engine/verification.ts) 与
[workspace/git.ts](../../packages/real-host/src/workspace/git.ts)。

审查检出的恢复与清理是 Align 的业务，用普通 git 完成：恢复只针对缺失且可恢复的检出；清理先核对候选已合入，
目录删除后用一个 ref 事务删除分支，目标或候选变了就保留分支。

## 4. 设置页

CLI 是否找到、版本和模型列表都来自 daemon 的登记与模型列表回报，按需询问、只存在内存里。用户能设的两样
存在 `<stateDir>/runtimes.json` 的 `providers`：CLI 路径（作为 `ALIGN_<KEY>_BIN`，启动 daemon 时转成
`ALIGN_RUNTIME_<KEY>_PATH`，修改后重启 daemon）和环境变量（随该 CLI 的每个任务下发）。CLI 自带的技能与 MCP
清单来自 daemon 的本机技能请求。

## 5. 测试

测试里的 `multica` 是 [daemon/fake-daemon.fixture.ts](../../packages/real-host/src/daemon/fake-daemon.fixture.ts)：
说同样的 HTTP 协议，运行 `fake-clis.fixture.ts` 的假 CLI，或按标记给出固定回合；所有 Host 测试都走真实的
hub 与 runtime。真实 CLI 的验收按 CLI、版本、系统和场景另行记录，假 daemon 通过不代表真实 CLI 可用。
