# 接入

Align 驱动你本机已经装好并登录的 CLI。它们的模型循环、权限模式、会话恢复和指令文件读取都用 CLI 自己的。

## 支持的 CLI

| 名称 | 可执行文件 | 协议 | 安装 | 登录 | 说明 |
| --- | --- | --- | --- | --- | --- |
| Claude Code | `claude` | stream-json | `npm install -g @anthropic-ai/claude-code` | `claude auth login` | 权限模式：plan、default、acceptEdits、bypassPermissions |
| Codex | `codex` | app-server（JSON-RPC） | `npm install -g @openai/codex` | `codex login` | 也会查找 macOS 的 ChatGPT.app 和 Codex.app 里的 `codex` |
| OpenCode | `opencode` | ACP（`opencode acp`） | `npm install -g opencode-ai` | `opencode auth login` | |
| GitHub Copilot | `copilot` | ACP（`copilot --acp`） | `npm install -g @github/copilot` | 按 CLI 提示 | |
| Cursor Agent | `cursor-agent` | ACP（`cursor-agent acp`） | `curl https://cursor.com/install -fsS \| bash` | 按 CLI 提示 | |
| Kimi Code | `kimi` | ACP（`kimi acp`） | 按厂商指南 | 按 CLI 提示 | |
| Hermes Agent | `hermes` | ACP（`hermes acp`） | 按厂商指南 | 按 CLI 提示 | |
| Kiro | `kiro-cli` | ACP（`kiro-cli acp`） | 按厂商指南 | 按 CLI 提示 | 探测超时 90 秒，比其他长；也会查找 macOS 的 Kiro CLI.app |
| DeepSeek Harness | `dsh` | stdio JSONL | 按厂商指南 | 按 CLI 提示 | 没有实时权限审批通道；也会查找 macOS 的 DeepSeek Harness.app |
| Antigravity | `agy` | 原生适配 | 按厂商指南 | 按 CLI 提示 | 没有交互式权限控制，不支持原生 MCP 注入和图片输入 |
| Pi | `pi` | one-shot（一次性 JSONL） | 按厂商指南 | 按 CLI 提示 | 只适合批量或只读任务，没有权限模式 |

“按厂商指南”表示 Align 没有内置一条稳定的安装命令，请看该 CLI 官方文档。

### Align 如何发现它们

1. 在 PATH 里找上表的可执行文件。
2. 运行 `--version` 确认能用。ACP 类 CLI 还会做一次 ACP 初始化探测。
3. 部分 CLI 有登录状态检查（Claude Code、Codex、OpenCode），未登录会在卡片上提示。
4. 你可以在设置里手动指定可执行文件路径。

安装好新的 CLI 后，切回 Align 会自动重新探测。

### 四类权限

不同 CLI 的权限模式名字不同。Align 统一归成四类：

| 类别 | 含义 |
| --- | --- |
| 只读 | 只分析，不改文件 |
| 写前询问 | 每次改动都问你 |
| 自动接受编辑 | 编辑自动通过 |
| 完全访问 | 不询问 |

ACP 类 CLI 的模式由 CLI 在会话里提供。

## MCP

Agent 能用两类 MCP 工具：

- **CLI 自己的 MCP**：你在 CLI 里配置的 MCP 服务，Align 不改写。项目级的 MCP 可以登记在 `.work/mcp.yaml`，里面只保存环境变量名，不保存密钥。
- **Align 内置的 `align` MCP**：每次运行由 Host 注入，让 Agent 读写工作树、黑板和上下文。

::: info 不支持原生 MCP 注入的 CLI
Antigravity 没有原生 MCP 注入。
:::

### `align` MCP 工具

同一组命令也有对应的 `align` 命令行。Agent 应优先直接调用 MCP 工具。

**每次运行拿到同一套工具**（没有级别，也没有按轮次区分的限制；下面的技能只是做法建议，不是权限）

| 工具 | 作用 |
| --- | --- |
| `task_get` | 读任务：标题、验收条件、节点上下文、检查命令 |
| `task_progress` | 报一句进度，进入任务时间线 |
| `task_ask` | 向人提问或请求批准，阻塞到回答 |
| `task_done` | 声明完成并给总结，改动被收集成候选提交 |
| `task_decision` | 追加一条决定到 `.work/decisions/<节点>.md` |
| `task_list`、`task_update` | 列任务；执行者只能把自己任务的状态设为 todo、running、waiting，不能设 done 或 review |
| `task_create` | 在任何频道新建任务 |
| `review_verdict` | 审查者交出对候选的结论：通过，或要求修改并列出发现 |
| `task_send`、`task_wait` | 给任务留言、等待其停点 |
| `area_list`、`area_get` | 读节点 |
| `board_read`、`board_claim`、`board_post` | 读、声明路径、发帖到黑板 |
| `context_register`、`context_health` | 登记上下文、体检 |
| `channel_pin`、`channel_unpin` | 固定或取消固定频道顶栏内容 |
| `memory_list`、`memory_save` | 读、存全局记忆 |
| `app_inspect`、`app_list`、`app_get` | 读个人应用规范和列表 |
| `agent_list` | 列小队和状态 |
| `file_read`、`file_write` | 读、写仓库文件 |
| `doctor` | 自检 |

**更多工具，同样所有运行都可用**

| 工具 | 作用 |
| --- | --- |
| `task_create`、`task_dispatch` | 新建任务、派发 |
| `area_create` | 新建节点 |
| `brief_get`、`brief_update` | 读、改共同理解；`brief_get` 还会带回未转成任务的批注 |
| `context_archive` | 归档上下文（须人同意） |
| `report` | 向人汇报 |
| `run_stop` | 停止一次运行 |
| `app_save`、`app_pin`、`app_unpin`、`app_remove` | 管理个人应用 |

## 技能

Align 内置 6 份协作技能，位于 `resources/skills/`。每次运行按角色自动注入，同时还会注入一份核心的 `align` 命令技能。

| 技能 | 作用 | 谁会拿到 |
| --- | --- | --- |
| `align-core` | 通用核心规程：三级 Agent 架构、工作树自主更新、黑板、汇报、全局记忆 | 所有角色 |
| `align-coordinator` | 总协调者规程：对齐共同理解，按频道和路径边界拆任务，审查候选交付 | 总负责 |
| `align-channel-worker` | 频道执行成员规程：读验收条件，在独立工作树里实现和验证，按纪律汇报 | 执行者 |
| `align-adversarial-reviewer` | 跨模型对抗式审查规程：零预设信任，对照验收条件和测试证据审计 | reviewer 角色 |
| `align-app-creator` | 个人应用开发规程：`app_inspect`、`app_save`、`app_pin` | 总负责 |
| `align-context-curator` | 上下文策展规程：维护决策文档、置顶规范、提炼全局记忆、出体检提案 | 总负责、reviewer、执行者 |

角色与技能的对应：

| 角色 | 注入的技能 |
| --- | --- |
| 总负责 | core、coordinator、app-creator、context-curator |
| reviewer | core、adversarial-reviewer、context-curator |
| 其他执行者 | core、channel-worker、context-curator |

技能注入的方式随 CLI 不同：Claude Code 用插件目录；Codex 和 Pi 用 `AGENTS.md` 里的可撤销标记块；其他 CLI 用各自的 agents-skills 目录。所有注入都限于单次运行，不写入你的全局配置。
