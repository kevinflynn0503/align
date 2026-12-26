# Align 产品与技术架构总纲

> 定版日期：2026-12-07。本文是 Align 的唯一架构总纲：前半部分给出**最终产品架构、技术架构、锁定技术栈与完整代码目录**；后半部分沉淀**Batch 1–4 开发计划与核心编排通信机制细则**。文内严格区分**已落地现状**与**待开发增量（Batch 1–4）**。产品定位见 [产品设计](product.md)，页面规范见 [交互设计](interaction.md)，开发验收见 [开发流程](development.md)。

---

## 1. 最终产品架构

### 1.1 四层系统总览

```mermaid
flowchart TB
  subgraph L1["1. 展示层 · @align/ui (React 19 + Mantine 9 + Tailwind 4)"]
    UI1["三段扁平侧栏<br/>项目/#频道 · 应用 · 平台"]
    UI2["#频道工作空间<br/>工作树 · 左右分栏上下文 · 频道管家对话 · 黑板报"]
    UI3["项目全局驾驶舱<br/>总览 · 3 档 LOD 节点图谱 · PR/分支 · 上下文"]
    UI4["统一对象层<br/>居中 WorkDetail · 运行/审查抽屉 · 记忆瀑布流 · 个人应用沙盒"]
  end

  subgraph L2["2. 桌面壳与控制面 · @align/desktop + @align/real-host + @align/plugin-kernel"]
    HOST1["HostCore / ProjectHost<br/>多仓库隔离 · IPC / Unix Socket RPC · HTTP Bridge + SSE"]
    HOST2["工作事实与状态<br/>.work/ WorkflowFiles · node:sqlite (Run + Blackboard)"]
    HOST3["三层编排器 · Coordination Engine<br/>SessionScope · Profile 并发队列 · Quiescence Join 汇总唤醒"]
    HOST4["插件沙盒微内核 · PluginKernel<br/>~/.align/apps 200ms HMR · align-app:// 受控协议"]
  end

  subgraph L3["3. 本地执行 · Multica daemon（third_party/multica 原样编译的 multica）"]
    ENG["找 CLI 与模型 · 注入技能/MCP/指令 · 工作树 · 会话续接 · 看门狗与进程清理"]
  end

  subgraph L4["4. 本机外部资源（零云端依赖）"]
    CLI["用户已登录外部 CLI<br/>Claude · Codex · OpenCode · Cursor · Kiro · Hermes ..."]
    FS["Git 仓库 (.work/ + Worktree) & 本机运行态 (~/.align/)"]
  end

  L1 <-->|"IPC / HTTP+SSE (@align/contracts)"| L2
  HOST3 <-->|"Host 扮演 Multica 服务端（HTTP /api/daemon/*）"| ENG
  ENG <-->|"原生流协议 / ACP / MCP"| CLI
  HOST2 <--> FS
  ENG <--> FS
```

### 1.2 智能体：路由、会话、身份（目标模型，2026-12-10）

> 状态：**已实现（2026-12-10）**，G1–G8 均已处理，见 §1.2.5 末尾说明。取代原“三层智能体”表和 [onboarding.md](onboarding.md) §2.1 里“前台智能体就是总负责”的说法。
> 原则：Align 是通用的编排层，执行全部交给 Multica 守护进程和用户自己的 CLI。这里只规定三件事：**一句话从哪进、到哪个 Agent 和哪条会话；哪些角色有长期会话；每个角色的身份怎么说**。工作方法、限制、职能清单不写，模型自己会做。

#### 1.2.1 四个角色

| 角色 | 有几个 | 存在哪 | 会话 |
| --- | --- | --- | --- |
| **前台** | 全机 1 个，所有项目共用 | `~/.align`（用户级） | 长期，1 条 |
| **项目总负责** | 每个项目 1 个 | `.work/agents.yaml`，`project.coordinatorId` | 长期，每个项目 1 条 |
| **频道负责人** | 每个频道 1 个（同一个 Agent 可兼管多个频道） | 频道的 owner | 长期，每个频道 1 条 |
| **执行者** | 按任务临时起 | 任务的负责人 | 每个任务 1 条，任务结束不再复用 |

新项目的总负责以前台的 CLI、模型为推荐值新建，但它是项目自己的 Agent，名字和会话都是自己的。

#### 1.2.2 路由：从哪进，到哪

Agent 决定用哪个 CLI 和模型（Agent 自己的配置）；“Agent × 作用域”决定会话。

| 入口 | Agent | 会话作用域 |
| --- | --- | --- |
| 没有打开项目的窗口、引导、侧栏顶部的前台入口 | 前台 | `desk` |
| 项目页的输入框和右侧对话 | 该项目总负责 | `project:<projectId>` |
| 频道页的输入框 | 该频道负责人 | `channel:<channelId>` |
| 任务的「开始 / 派发」、任务详情里的追问 | 任务负责人 | `task:<taskId>` |
| 系统唤醒（任务结束后的检查、批次汇总） | 被唤醒的那一层（总负责或频道负责人） | 同上一层的长期会话 |

谁能把工作交给谁，都可以：人可以直接和前台、总负责、频道负责人对话；总负责可以直接派给执行者，也可以把一块工作交给频道负责人去拆；频道负责人拆完派给执行者。前台把项目里的事转给该项目总负责。

#### 1.2.3 会话

- **有长期会话的**：前台、总负责、频道负责人。每次都往同一条会话里发，靠 CLI 原生的续接（Multica 守护进程按“上一条会话 id”续接）。
- **按任务的**：执行者。一个任务一条会话；任务没做完（被停止、中断、失败）时，任务上记着“上次是谁、做到哪”，**「继续」** 接着原会话，**「重新开始」** 开新会话。记录在本机运行数据（`state.db`），不写进仓库。
- **上下文压缩**：Align 不做。Claude Code、Codex 等 CLI 在上下文接近上限时会自己压缩；Multica 也不做压缩，它只负责续接，续接失败时退回新会话，并清理 14 天没动过的 Codex/Hermes 会话存储。会话因此断掉时，下一轮从项目资料（共同理解、工作树）重新开始，不影响工作事实。每个对话面板提供一个“开始新会话”，由人手动开。

#### 1.2.4 身份（注入给 Agent 的说明，英文）

所有角色共用一段产品说明，再加一句自己的身份。现有的 `resources/skills/align-*` 角色技能（共约 5 000 词的工作原则和决策表）按此精简。

共用的产品说明：

> Align organises work for a person across their local repositories. There are four roles: the front desk (one for the whole machine, sees every project), a project lead per project, a channel lead per channel, and executors that do one task each. Work flows down: the person or a lead creates tasks and dispatches them; results come back on the task. Use the `align` tools to read and change projects, channels and tasks.

各角色一句身份：

| 角色 | 身份 |
| --- | --- |
| 前台 | You are {name}, the person's front desk. You can see every project on this machine. Help the person across projects, open or create projects, and pass project work to that project's lead. |
| 项目总负责 | You are {name}, the lead of the project {project}. You decide how the work is split into channels and tasks. Dispatch a task to an executor yourself, or hand a channel's work to its lead to split. |
| 频道负责人 | You are {name}, the lead of the channel #{channel} in {project}. Split this channel's work into tasks and dispatch them. |
| 执行者 | You are working on the task "{task}" in #{channel} of {project}. Do it and report the result on the task. |

#### 1.2.5 现状与差距（2026-12-10 代码核对）

| # | 现状 | 位置 |
| --- | --- | --- |
| G1 | 前台只是一份配置文件（CLI/模型/强度），没有自己的 Agent 和会话；引导用它新建项目总负责，名字都从 Ada 开始取，看起来像同一个全局 Agent | `real-host/src/platform/front-desk.ts`、`ui/src/store/onboarding.ts:850-875` |
| G2 | 侧栏顶部的“前台”入口打开的是当前项目的总负责 | `ui/src/components/sidebar.tsx`（`nav="chat"`） |
| G3 | 项目没设总负责时，自动拿花名册里任意一个 coordinator 顶上并写回 | `ui/src/screens/coordinator/who.ts`、`screens/coordinator/index.tsx:21-28` |
| G4 | 频道按“owner → 子树里任一负责人 → 总负责 → 任意 Agent”挑人，可能接着别人的会话说话 | `ui/src/screens/channel/channel-agent.ts`、`ui/src/store/conversations.ts:145-170` |
| G5 | 被人停止的运行不能“继续”，任务退回待办；任务上没有“上次工作” | `real-host/src/coordination/engine.ts:567-622`、`engine/recover.ts` |
| G6 | “执行中”把总负责的后台检查也算进去（截图里的“执行中 1/1”就是一条后台检查） | `ui/src/store/hooks.ts:291-420` |
| G7 | 任何运行停止/失败都叫醒总负责检查，CLI 不可用时反复失败重试（本机一个项目 72 次检查 66 次失败） | `real-host/src/coordination/supervision/loop.ts` |
| G8 | 角色技能过长，写满工作原则和决策表 | `resources/skills/align-*/SKILL.md` |

处理结果（2026-12-10）：G1/G2 前台是独立 Agent，住在不列入项目的 `~/.align/desk`，有自己的对话，侧栏顶部入口；新项目总负责取下一个空名字。G3 只在本项目花名册里回退，不会是前台，保留。G4 频道对话 = 频道负责人，没有则项目总负责。G5 停止、失败、中断的任务都可「继续」（同一会话、仅最后一次运行），并显示「上次」。G6 执行中只算任务运行。G7 人停止的运行不唤醒总负责，连续失败按 1→30 分钟退避。G8 总负责技能精简到身份与能做的事。

#### 1.2.6 已确认（2026-12-10）

- **前台有自己的对话**：一条跨项目的长期会话。
- **会话按需建立**：频道负责人、总负责的会话在第一次用到时才开始；还没用过的频道，对话就是空的，不额外提示、不找别人代管。频道建好时负责人就跟着定下来（默认用总负责的配置），不需要单独配置这一步。

落地顺序：先修显示（G6、G7）→ 分清身份和路由（G1–G4）→「继续」（G5）→ 精简技能（G8）。每步同时更新 [flow-audit.md](flow-audit.md) 的对象 × 动作表和旅程测试。

### 1.3 双域数据归属（Git 事实 vs 仓库外运行态）

| 域 | 存储位置 | 存放内容 | 读写权威 |
| --- | --- | --- | --- |
| **项目事实域（进 Git）** | `<repo>/.work/` | `project.yaml`、`definition.yaml`、`nodes.yaml`（工作树主账）、`context.yaml`、`agents.yaml`（Profile 库）、`pins.yaml`（频道置顶）、`project/*.md`、`modules/*.md`、`notes/`、`canvas/` | `WorkflowFiles`（串行校验写回） |
| **运行态域（仓库外）** | `~/.align/` | `projects/<hash>/state.db`（`node:sqlite`：Run、时间线、停点、**黑板报表 `[Batch 2]`**）、原生会话句柄、隔离 Worktree、日志、`apps/`（个人应用源码）、`app-bindings.yaml`、`memories.yaml`（跨项目记忆） | `RealHost` + `PluginKernel` |

---

## 2. 技术架构与锁定技术栈

### 2.1 进程模型与三条数据流

默认运行为 **Electron 主进程 + 单一常驻本地 Host 进程**，多窗口共享同一个 `HostCore`（同仓库复用同一个 `ProjectHost`，切换项目严格携带 `projectScope` 防串写）：

```text
[界面交互流] React 组件 → store/ → host/queries & vm → IPC Host (或开发态 HTTP Bridge)
            → Electron main → Unix Socket JSON-RPC → RealHost → ProjectHost → 业务域

[Agent 工具流] 外部 CLI / align CLI → align-mcp (stdio shim) → 本机带鉴权 HTTP Bridge
              → 共用命令表 (coordination/tools) → ProjectHost → .work/ + SQLite + SSE 广播

[执行回流流]   Coordination Engine → daemon/runtime → daemon/hub（Multica 服务端）→ multica daemon → 外部 CLI 子进程
              → TaskMessage → 一次转换与脱敏 → TimelineEvent / 停点 / 黑板报 → SSE/IPC 失效通知 → UI 读回
```

### 2.2 精确锁定技术栈

以下版本均以仓库根目录 [package.json](../../package.json)、[pnpm-workspace.yaml](../../pnpm-workspace.yaml) 与 [third_party/multica/source.json](../../third_party/multica/source.json) 指向的 Multica `server/go.mod` 为唯一真源：

| 层次 | 技术选型与锁定版本 | 选用理由 |
| --- | --- | --- |
| **语言与工程基座** | Node `>=24.18.0 <25`、TypeScript `7.0.2`、pnpm `11.17.0`（`catalogMode: strict`）、Turborepo `2.10.6`、Oxlint `1.75.0`、Prettier `3.9.6` | 全仓共享严格契约与工具链门禁；前后端零序列化心智割裂 |
| **桌面壳与打包** | Electron `43.10.1`、electron-vite `5.0.0`、electron-builder `26.15.3` | 本机进程管理、自定义受控协议 `align-app://` 与原生桌面分发 |
| **前端界面与视觉** | React `19.2.8`、Mantine `9.6.0`（无障碍行为原语）、Tailwind CSS `4.3.3`、Tabler Icons `3.46.0`、Motion `13.2.0`、Lexend + Geist Mono | 单一设计令牌（`styles.css`）、深浅主题同步、6 条机器校验的 UI 硬规则 |
| **状态、图谱与富文本** | TanStack Query `5.101.4`、`@xyflow/react` `12.10.0`（LOD 节点图谱）、Milkdown `7.22.1`（Markdown 编辑器）、Excalidraw `0.18.1`（原型白板）、Mermaid `11.17.2` | 查询驱动读回而非前端猜状态；节点图谱与上下文编辑开箱即用 |
| **本地持久化** | Node 24 内置 `node:sqlite`（`DatabaseSync`）、`yaml` `2.9.0`、JSON/Markdown | **零 C++ 原生编译依赖、零外部数据库/Redis 守护进程**，部署极简 |
| **协议与执行** | Multica daemon（Go，原样编译自 `third_party/multica/<提交>/server`）、`@modelcontextprotocol/sdk` `1.27.1`、Zod `4.5.4` | 外部 CLI 的发现、注入、工作树与会话续接全部用 Multica 的实现；Align 只保留 `align` MCP 与业务逻辑 |
| **质量与验收测试** | Vitest `4.1.10`、Testing Library (`@testing-library/react` `16.3.3`)、happy-dom `20.11.2`、Playwright `1.63.0` | 契约单测 + 7 条工作台主路径回归 + 真实浏览器视觉验收 |

### 2.3 开源复用与洁净室边界

| 来源项目 | 许可与归属 | 采纳内容（已落地 / 规划） | 明确不采纳 |
| --- | --- | --- | --- |
| **Multica**（`third_party/multica/62f74502`, v0.17.4，`source.json` 为唯一固定点） | Multica License + NOTICE（随包附完整声明） | 原样运行其 daemon（`multica`），Host 扮演其服务端；消息类型、工具调用配对等呈现规则沿用 Multica | 不改其代码；不引入其云服务端、Postgres、多租户账号、商业 `ee/` 包或其界面代码 |
| **DeepSeek Harness**（`third_party/dsh/da0d9842`） | MIT | 已派生：`@align/plugin-kernel` 微内核生命周期、200ms HMR 与受控 `window.alignApp` 沙盒桥 | 不接管 Align 主舞台路由与 `.work/` 数据权威 |
| **Claude Code Agent Teams / Beads** | 仅架构理念借鉴（零源码复制） | 借鉴共享任务列表 `dependsOn` 自动解锁、无工牌内部子智能体、Git 账本单一真源理念 | 不引入外部 Go CLI 账本（避免与 `.work/nodes.yaml` 双写）或复杂官僚角色层 |
| **`mcp_agent_mail`** | **含受限方附加条款，严禁复制任何源码** | 仅在洁净室自研中借鉴 3 个通信原语命名：`board_post`、`board_read`（游标增量）、`board_claim`（路径占用） | 零代码复用、不引入其 Python/Rust 后台进程 |

---

## 3. 最终代码目录树与依赖边界

下表完整反映当前已清理收口后的单仓结构，并明确标出 **Batch 1–3 待新增的极简文件**（全量增量仅约 6 个高内聚文件，不新增任何子包或独立进程）：

```text
canvas-agent/
├─ .work/                               # 本项目唯一组织事实（Git 真源）
│  ├─ project.yaml                      # 项目入口与 L1 总管绑定
│  ├─ definition.yaml                   # 节点类型、状态、关系定义
│  ├─ nodes.yaml                        # 项目、频道与工作树主账
│  ├─ context.yaml                      # 登记资料索引（归档条目 navigation: false）
│  ├─ agents.yaml                       # Agent Profile 能力库定义
│  ├─ pins.yaml                         # 频道置顶文档 / 个人应用 / 外链
│  ├─ project/                          # 仅保留 4 份正式总纲（product / architecture / interaction / development）
│  └─ modules/                          # 7 份模块契约（work / runtime / coordination / workspace / ui / platform / site）
├─ apps/
│  ├─ desktop/                          # Electron 桌面壳（窗口、IPC 代理、align-app://、Host 进程拉起）
│  │  ├─ src/main/                      # 主进程：host-process / host-ipc / sessions / renderer-protocol / webview-security
│  │  ├─ src/preload/                   # 受控 IPC 桥
│  │  ├─ src/renderer/                  # 挂载 @align/ui + IPC Host
│  │  └─ scripts/                       # build-multica-daemon.mjs（编译 Multica daemon）、browser-host.mjs（开发态真 Host 桥）
│  └─ site/                             # 产品官网与交互展示页（复用 @align/ui + @align/mock）
├─ packages/
│  ├─ contracts/src/                    # 零外部包依赖的唯一契约层（Host 接口、对象、事件、命令、插件、黑板报 [Batch 2]）
│  ├─ plugin-kernel/src/                # 个人应用沙盒微内核（kernel / host / client、200ms HMR、alignApp 桥）
│  ├─ real-host/src/                    # 核心本地控制面（可整体作为独立服务并入未来主项目）
│  │  ├─ work/                          # .work 读写、node:sqlite 持久化、session-scope、pins
│  │  │  └─ board.ts                    # [待新增 Batch 2] 树状轻量共享黑板报存储（SQLite + 游标 + 路径声明）
│  │  ├─ daemon/                        # Multica daemon 的服务端（hub）、对话任务运行时、消息转换
│  │  ├─ runtime/                       # CLI 目录（runtime id ↔ Multica provider）、Registry、设置页信息、进程组租约
│  │  ├─ plugins/                       # ~/.align/apps 个人应用、频道绑定、~/.align/memories.yaml 全局记忆适配
│  │  ├─ coordination/                  # 三层编排核心
│  │  │  ├─ engine.ts + engine/         # 会话池、输入组装（含记忆注入 [Batch 2]）、Profile 并发队列 [Batch 2]、审查与兜底写回
│  │  │  ├─ mcp/                        # MCP 注册与解析（Batch 1 修复失效继承 MCP 降级跳过）
│  │  │  ├─ supervision/                # 监督汇总（Batch 2 升级为 Quiescence Join 批次归零 + Digest 唤醒）
│  │  │  ├─ skill/                      # 内置与用户 Skill 目录、物化与按需注入
│  │  │  └─ tools/commands/             # CLI/MCP 共用命令表（task / board [Batch 2] / memory [Batch 2]）
│  │  ├─ workspace/                     # Git 只读历史、worktree 生命周期、差异与候选合并
│  │  ├─ preview/                       # 静态 HTML、受控 TSX、开发服务隔离预览宿主
│  │  └─ platform/                      # HostCore、ProjectHost、RealHost、Unix Socket RPC、HTTP+SSE Bridge
│  ├─ ui/src/                           # 唯一产品前端（浏览器与 Electron 100% 复用）
│  │  ├─ store/ + host/                 # 唯一数据出口（TanStack Query + vm 映射；screens/components 禁止直连 Host）
│  │  ├─ shell/                         # TopBar、通知中心、输入框（无 TabBar）
│  │  ├─ components/                    # primitives、三段扁平 sidebar、居中 work-detail、pickers、rows、editor
│  │  │  └─ board/blackboard-feed.tsx   # [待新增 Batch 3] 频道/全局轻量黑板报动态流
│  │  ├─ drawer/                        # 独立运行时间线、会话、审查与权限响应抽屉
│  │  └─ screens/                       # 精简 14 页面：channel / project(含 LOD 图谱) / apps / global(记忆+组件库)
│  │                                    # / coordinator / notes / files / canvas / agents / skills / code / settings / onboarding / first-run
│  ├─ mock/src/                         # 内存 MockHost（UI 开发与 7 条主路径验收）
│  └─ cli/src/                          # align 命令行客户端与 Host 发现
├─ resources/
│  ├─ skills/                           # 内置协作 Skill（Batch 2 收口为精简核心协议 Skill）
│  └─ templates/                        # 项目初始化模板（work-default / research）
├─ tooling/
│  └─ scripts/                          # check-architecture / check-ui-rules / check-docs / check-workspace / i18n 门禁
└─ third_party/                         # 固定 revision、完整许可与校验和记录（multica / dsh / lobe-icons / octicons）
```

### 3.1 架构依赖红线（由 `tooling/scripts/check-architecture.mjs` 强制校验）

- **包级单向依赖**：`contracts` 零工作区依赖 → `plugin-kernel`、`real-host`、`mock`、`cli` 依赖 `contracts` → `ui` 只通过 `contracts` 与 `store/` 访问 Host → `desktop` 装配 `ui` + `real-host`。
- **Host 域内单向依赖**：`work`、`runtime` 零横向依赖；`workspace → work`；`daemon → runtime`；`coordination → runtime / work / workspace`；`platform` 装配全部领域。
- **未来并入主项目的解耦接缝**：`@align/contracts` 定义完整 RPC 边界，`@align/real-host` 可作为独立本地服务嵌入任意桌面或 Web 主壳，`@align/ui` 只需注入一个 `Host` 实例即可完整挂载。

---

## 4. 后续开发计划（Batch 1 → Batch 4）

当前已于 `07ecf4b9` 与 `2b66e94a` 完成基础界面瘦身（零 TabBar 扁平 `#频道`、记忆瀑布流、内置 Skill 展示与 `plugin-kernel` 落地）。后续按 4 个端到端批次推进，每批必须通过 `pnpm verify` + 真实 CLI / 浏览器验证门禁后再进入下一批：

| 批次 | 核心目标 | 关键改动落点 | 端到端验收门禁 |
| --- | --- | --- | --- |
| **Batch 1 · 基础对话修通与体验抛光** | 让真实 CLI 对话 100% 稳定起跑、可见可控 | 1. 修复 `coordination/mcp/registry.ts` 与 `configuration.ts`：继承原生 CLI MCP 缺环境变量时降级警告并跳过，不中断启动<br/>2. 对话页头支持直切/新建 Agent Profile，清晰展示错误原因与恢复动作<br/>3. 时间线工具调用卡片默认折叠、可展开查看参数与输出<br/>4. 清理 `.work/agents.yaml` 默认可用配置 | 在真实仓库用本机可用 CLI（如 OpenCode / Cursor）发出对话并收到流式回复与折叠工具卡；失效原生 MCP 仅告警不崩溃 |
| **Batch 2 · 三层编排、自主写回、黑板报与记忆闭环** | 跑通多 Agent 协同、零上下文爆炸汇报与统一记忆 | 1. `session-scope.ts` 落地三层作用域（`project:` / `channel:` / `task:`）<br/>2. `coordination/engine.ts` + `queue.ts` 落地 Per-Profile 并发队列（`queued`、`maxConcurrent`）+ `dependsOn` 自动解锁<br/>3. 放开 `tools/commands/task.ts` 让 L3 执行 Agent 自主更新状态与收尾摘要，SSE 实时刷新前端<br/>4. 新增 `work/board.ts` + `tools/commands/board.ts`（`board_post` / `board_read` / `board_claim`）<br/>5. `supervision/loop.ts` 升级为 **Quiescence Join（批次归零 + 15s 防抖 + ≤1500 字摘要 Digest）**<br/>6. `engine/input.ts` 自动注入相关 `~/.align/memories.yaml` 并暴露 `memory_list` / `memory_save` MCP<br/>7. 收口 1 套精简通用的核心协作 Skill | 模拟 + 真实双任务：L1/L2 派发 2 个并行 L3 任务，L3 自主更新状态与发黑板报；全部完成后 L2 仅被 Digest 唤醒 1 次，UI 毫秒同步 |
| **Batch 3 · 前端视图与导航终态收口** | 补齐所有可查看视图，达成设计终态 | 1. 左侧栏收口为三段：`项目总管 + 项目/#频道` → `应用`（内置笔记/记忆 + 个人应用 + 应用库）→ `平台`（Agents / Skills / 设置）<br/>2. `screens/project/node-graph.tsx` 升级为 3 档语义缩放（LOD）节点图谱（远景频道簇 / 中景任务连线 / 近景实时状态）<br/>3. `#频道` 内接入轻量黑板报动态流（`components/board/blackboard-feed.tsx`）与频道管家专属会话入口<br/>4. 对话输入框支持 `@` 统一引用频道、文档、记忆与个人应用 | `workbench.test.tsx` 7 条主路径全绿；`check:ui` + `test:tooling` 全绿；Playwright / 浏览器 1440×900 实拍零控制台错误 |
| **Batch 4 · 真实多 CLI 压力验证与打包准备** | 真实长链路稳定性与桌面可分发状态 | 1. 真实仓库多 CLI 并发压测（并行 worktree、排队接续、中断重启恢复、进程组清扫）<br/>2. Electron 桌面包全链路核验（`align-app://` 协议、个人应用 HMR、内嵌 Multica daemon）<br/>3. 更新模块能力矩阵与实测证据归档 | 真实 Electron 打包产物在 macOS arm64 完成完整“对话 → 拆任务 → 并行执行 → 自主回写 → 归零汇总”闭环 |

---

## 5. 核心编排与通信机制细则（附录）

### 5.1 并行派发 vs 排队执行决策规则

1. **何时并行派发**：任务之间无 `dependsOn` 依赖、目标代码路径无重叠（或已分配独立 Git Worktree）、且未触发以下两级并发上限。
2. **两级并发流控与自动排队**：
   - **Per-Profile 并发上限（`AgentProfile.maxConcurrent`，默认 `1` 或按需调高）**：同一个 Profile 的任务超限时进入 `queued` 排队，前序任务结束自动出队，不再粗暴报错 `agentBusy`。
   - **仓库级并发上限（`maxParallelRuns`，默认 `3`）**：防止本机 CPU、内存与 API 限流被打爆。
   - **DAG 自动解锁**：存在 `dependsOn` 的下游任务保持等待，所有直接前置任务进入 `done` 且检查通过后由 Host 自动触发出队。
3. **写区软互斥**：通过黑板报 `board_claim(paths)` 声明独占写路径；重叠写路径默认提示冲突并排队，只读调研/审查任务可无锁并发。

### 5.2 三层通信边界与硬护栏

系统坚持 **80% 黑板报（异步零唤醒）+ 20% 有界透明直邮**，所有直邮同时镜像记录在黑板报中便于人类随时审计：

| 通信路径 | 策略 | 护栏 |
| --- | --- | --- |
| `L1 → L2`（下发） | 允许直接唤醒目标频道管家 | 仅在跨频道复杂目标时下发；简单单点任务 L1 可直接建单派给 L3，避免“传话筒”损耗 |
| `L2 → L1`（上报） | **默认写黑板报（0 唤醒）**；仅跨频道冲突或重大里程碑才显式升级唤醒 L1 | 禁止把日常进度逐条推送给 L1 |
| `L2 ↔ L2`（跨频道协商） | 允许单轮结构化请求（如核对接口契约） | **硬限制 Hop ≤ 2**（A 问 B → B 答 A 即终止），超跳自动升级 L1 裁决 |
| **`L3 ↔ L3`（执行者横向私聊）** | **硬禁止（协议层不提供点对点通道）** | 防止短命会话生命周期错配、互等死锁与绕过账本的隐蔽契约漂移；协作需求一律写 `board_post` 或标记 `blocker` 由 L2 协调 |

### 5.3 抗上下文爆炸的下级汇报机制

**严禁使用定时轮询（Cron）反复唤醒管家读状态**，统一采用事件驱动的三级触发器：

1. **静默记账（0 唤醒，覆盖日常进度）**：普通进度广播、文件占用声明，以及批次内还有兄弟任务处于 `running` / `queued` 时的单条任务完成，仅落盘 SQLite 黑板报并经 SSE 推送给人类 UI，**绝不唤醒上级 Agent**。
2. **批次归零统一唤醒（Quiescence Join，主力机制）**：
   - 当某频道（或某批次）下所有 `running` / `queued` 任务归零后，等待 **15 秒防抖窗口**，将上一游标 `lastReadBoardSeq` 之后的新增完成条目打包成一份 **纯摘要汇总（Summary-Only Digest，严格 ≤ 1500 字，不含原始工具日志）**，一次性唤醒对应 L2 管家。
   - **反饥饿兜底**：若超长队列持续运行不归零，满足 `未读完成数 ≥ 5` **且** `距上次唤醒 ≥ 10 分钟` 时，触发一次低频 Digest 唤醒。
   - **人工随手带出**：人类主动在 L2 对话时，自动把 `lastReadBoardSeq` 之后的未读摘要拼入本轮前缀并推进游标，省掉额外唤醒。
   - **按需下钻**：管家仅在发现异常时主动调用 `task_get --timeline` 或读 diff，平时绝不吞咽原始日志。
3. **紧急旁路（0 延迟直通）**：出现显式 `blocker`、阻塞后续 DAG 的关键前置任务失败、或 Watchdog 判定卡死超限时，跳过等待立即唤醒 L2 与人类通知中心。

### 5.4 树状轻量共享黑板报接口（Batch 2 新增，零外部进程）

直接作为现有 `state.db`（`node:sqlite`）中的两张轻量表 `board_entries`（含递增 `seq`、`scope_type: project|channel|task`、`scope_id`、`kind: progress|decision|blocker|handoff`、`summary`）与 `board_claims`（含 `paths`、`owner_run_id`、`expires_at`），对外暴露 3 个 MCP 工具：

- `board_post({ scope, kind, summary, refs? })`：写入一条精简结构化动态并触发 SSE 推送。
- `board_read({ scope, sinceSeq?, limit? })`：按游标增量读取未读动态，返回最新 `latestSeq`。
- `board_claim({ paths, ttlSec? })` / `board_release()`：声明或释放当前任务独占修改的代码路径，自动随 Run 结束回收。
