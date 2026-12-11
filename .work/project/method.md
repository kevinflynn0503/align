# 项目构成与拆解方法

状态：候选设计（2026-12-08）；第 8 节所列实施项已实现并有行为测试（见该节状态列），未在真实 CLI 上做全量验收，第 7.3 节的回归判据仍待跑。本文回答三件事：一个项目在 Align 里由什么构成，目标怎样拆成频道和任务，总负责与频道负责人各自怎么做。第 4 节的引导路径是对 [首次使用与项目搭建](onboarding.md) 第 2、5 节的修订；采纳后合并回该文件，本文保留方法部分。第 7 节的示例不是已落地结果。

> **已撤销的限制（2026-12-08，用户决定）**：下文凡是把命令、提案或数量限定给某一类运行的规则，一律不再生效——命令表不再有 `level`，任何一次运行都能调用任何 `align` 命令（`area_create`、`task_create`、`task_dispatch`、`task_send`、`plan_propose`、`brief_update`、`report`、`review_verdict` 等）；没有只读的规划轮或提问对话；频道负责人权限、`splitAllowed`、每次运行的 send 次数限制、`task_send` 对同一任务的「先等待」限制都已删除（只留一个很宽的循环兜底）。`plan_propose` 是随时可用的工具，把整份计划交给人审阅；直接建频道和任务同样可以。提案只检查数据自洽：id 唯一、引用存在、依赖无环、负责人未归档。频道数、任务数、依赖链长度、路径重叠、验收强弱不再校验。`planning:` 配置只作为偏好写进提示，不再约束提案。保留的核心：Agent 调用 `task_done` 只把候选交去审查，`done` 由 Host 在人审阅合并后设置，Agent 不能用 `task_update` 直接设 `done`/`review`；引导首轮仍用提案让人审阅。

## 1. 诊断：为什么拆得又少又差

「AI 相机」是已有 iOS 代码的仓库（约 4100 行 Swift、一份 35KB 的方案文档），结果只得到一个落在项目根上的任务。原因主要在流程，不在模型：模型被要求只交一个任务，也没拿到足够的材料。

| 编号 | 原因 | 证据 | 影响 |
| --- | --- | --- | --- |
| D1 | 老仓库被判成新仓库 | `repoKind` 调用 `host.listFiles()`（`packages/ui/src/store/onboarding.ts`）；真实 Host 的 `listFiles` 只返回已登记的上下文条目（`packages/real-host/src/platform/project-host.ts`），不是仓库文件树。该仓库 `.work/context.yaml` 的 `items` 为空 | 非样板文件数恒为 0 到 1，永远小于 3，所有尚未登记资料的仓库都走「新项目」路径 |
| D2 | 首件工作被强制为一个任务 | `onboardingFirstWorkPrompt` 要求 `areas` 为空、`tasks` 恰好一个；`onboardingFirstWorkValid`（`packages/contracts/src/onboarding.ts`）在 Host 侧再校验一次 | 即使模型想拆，提案也会被拒绝；一个任务挂在项目根，没有频道 |
| D3 | 老仓库路径的提示太薄 | `proposalShape` 只有一句「节点 3–7 个，任务 4–10 个」，材料只读目录和 README、docs、package 清单（`prompt.ts`） | 没有粒度、依赖、验收、归属规则；不读提交记录、TODO、对话历史 |
| D4 | 提案结构表达不了拆解 | `plan_propose` 的任务只有 `id/title/areaId/acceptance`；接受时 `assignee` 为 null，`parentId` 为 null，节点 `owner` 为 null（`proposal.ts`）。`dependsOn`、`goal` 无处写 | 即使拆得好，也无法表达先后、子任务和负责人，接受后全部平铺、无人认领 |
| D5 | 历史对话来源未实现 | `onboarding.md` 第 4 节设计了 `workspace_setup` 意图和六类材料；`OnboardingBootstrapIntent` 目前只有 `first_work`、`project_plan` | 「从已有对话继承任务」没有入口，总负责看不到未完成的事 |
| D6 | 技能没有教拆解 | `align-coordinator` 只讲 paths 边界、讨论与派发的区别；`align-channel-worker` 完全不涉及拆分；`align-core` 写「频道管家把需求拆成子任务」 | 没有任务大小、数量、验收、依赖的规则 |
| D7 | 持续拆解的角色不存在 | 频道负责人只是 `owner` 字段，不是常驻会话（`apps/docs/concepts.md`、`onboarding.md` 6.5）；`task.create` 权限为 coordinator，执行者调用不了 | 「频道内继续往下拆」在现有权限下没人能做 |
| D8 | 命令缺字段 | `task.create` 没有依赖参数，`area.create` 没有 summary、policy | 总负责用命令建树时同样表达不了依赖 |

结论：先修 D1、D2、D4，拆解数量和结构才有可能变好；再用 D3、D6 的提示和技能提高质量；D5、D7 决定能不能「继承」和「持续拆」。换更强的模型只解决 D3、D6 的一部分。

处理进度：D1、D2、D4、D7、D8 已按第 8 节实现；D3、D6 由提示里的方法段和技能处理；D5 部分实现（只有 Claude Code 与 Codex 的本机对话，经 Host 摘要后给总负责）。

## 2. 项目构成

### 2.1 对象及其用途

| 对象 | 是什么 | 存放位置 | 用来回答 |
| --- | --- | --- | --- |
| 项目 | 一个仓库对应一个项目，根节点 | `.work/project.yaml`、`nodes.yaml` | 这个仓库要达成什么 |
| 频道（Area / 节点） | 长期存在的责任边界：一块代码、一个模块或一类工作；可嵌套 | `nodes.yaml`；字段 `title/parentId/paths/summary/owner/docs/policy` | 谁对这块负责，边界在哪 |
| 任务 | 一次可完成、可验证的工作，挂在频道下，可有子任务 | `nodes.yaml`；字段 `goal/acceptance/parentId/assignee/dependsOn/status` | 这一件要做成什么样 |
| 上下文 | 需要和人对齐的文档与决定 | `context.yaml`、`decisions/<节点>.md`、`understanding/` | 为什么这么做，什么已经定了 |
| 黑板 | 运行中的短期状态：路径占用、阻塞、交接 | Host 的 SQLite，工具 `board_*` | 现在谁在做什么 |
| 智能体 | 能力与身份模板：运行时、模型、权限、技能、并发 | `agents.yaml` | 谁来做 |
| 技能 | 给智能体的方法规程 | `resources/skills/`、项目 `skillsDir` | 怎么做 |
| 应用 | 个人沙盒应用与官方应用 | `~/.align/apps/` | 工具与可视化 |

三本账的分工不变（见 [上下文管理方法](../../apps/docs/context-method.md)）：事进工作树，知进上下文，现在进黑板。拆解只作用于工作树，但每个频道和任务要能指回上下文里的依据。

### 2.2 怎样从代码划分频道

按以下顺序判断，前一条不足以决定时再看后一条：

1. **路径边界**：一个频道对应一组互不重叠的目录（`paths`）。两个频道的 paths 不能相交；跨频道的集成代码单独成频道或留在项目根。
2. **模块职责**：按代码里已经存在的分层目录划分，不按文件数。Swift 工程看 `Camera/`、`Intelligence/`；前后端分离看 `web/`、`server/`；monorepo 看 `packages/*`。
3. **生命周期与归属**：改动节奏、负责的人或智能体不同的部分分开（例如发布配置和业务代码）。
4. **文档型频道**：方案、设计稿、调研等没有代码路径的工作，单独成频道，不使用工作树隔离。

粒度规则：

| 规则 | 取值 |
| --- | --- |
| 频道数量 | 2 到 7 个；超过 7 个先合并。少于 2 个说明没有拆频道，只允许用于只有一块代码的仓库 |
| 一个频道的下限 | 至少有 3 个以上可独立交付的任务可预期，或有独立的负责人、独立的验收方式；否则并入相邻频道 |
| 一个频道的上限 | 预期同时进行的任务不超过 5 个；超过时拆成子频道（最多两层） |
| 命名 | 名词短语，写职责不写技术栈（「相机采集」而不是「Swift 相机」）；id 用 kebab-case；summary 一句话写清边界与不管什么 |
| 负责智能体（`owner`） | 默认继承总负责的运行时；代码量大、改动频繁或需要不同模型的频道单独指定；`owner` 不是常驻会话，只决定默认派给谁 |
| 工作树隔离（`policy.worktreeIsolation`） | 代码频道开启（默认）；纯文档频道关闭；有两个以上并发任务写同一频道时必须开启 |
| 审查门禁（`policy.adversarialGate`） | 涉及资金、权限、隐私、数据迁移的频道开启，其余按项目默认 |

## 3. 拆解方法

### 3.1 四个层级

```
目标（项目或频道的一句话结果）
  └─ 频道工作（一个频道在本阶段要达成的里程碑，写进频道 summary 或一个顶层任务）
       └─ 任务（一个负责人、一个可验证结果、一次 Run 可完成）
            └─ 步骤（任务内部，由执行者自己安排，不建节点）
```

- 步骤不入工作树；执行者用 `task_progress` 记录里程碑即可。
- 任务下可以再有子任务，仅当任务超出单次 Run，且子任务各自可独立验证（见 3.3）。

### 3.2 一个合格任务的构成

| 部分 | 要求 | 对应字段 |
| --- | --- | --- |
| 负责人 | 一个，且一个任务只有一个 | `assignee`，缺省继承频道 `owner` |
| 结果 | 一句话，写成「做成什么」而不是「做什么」 | `title` |
| 输入 | 依据的文档、接口、前置任务 | `goal` 中引用路径，`dependsOn` |
| 交付物 | 可检查的东西：文件、行为、测试、截图 | `goal` |
| 约束 | 不能动的路径、不能引入的依赖、兼容范围 | `goal`，路径落在频道 `paths` 内 |
| 验收 | 能由别人独立核对的条目；至少一条是命令或可观察的行为 | `acceptance` |

大小标准：一次 Run 能做完，预计不超过 `runMaxHours` 的一半（默认 4 小时，即约 2 小时）；超过就拆。不到 20 分钟的改动并入相邻任务。

### 3.3 什么时候拆、怎么拆

沿用 Multica 的规则（`server/internal/daemon/execenv/runtime_config_sections.go` 的 Sub-issue Creation 和 `builtin_skills/multica-platform/references/sub-issues.md`），做三处调整：

1. **默认一个任务一个负责人一次合并**，不为了「看起来细」而拆。
2. **只在三种情况下拆**：各部分可以单独合并和验证；部分之间改动的代码互不重叠；部分需要不同负责人（含人工步骤）。
3. **按用户可见的行为切，不按层切**。「相机采集」里「预览能显示」「能拍照并保存」是两个任务；「写协议、写实现、写界面」不是。

拆分时在父任务或汇报里写明每一块为什么独立。

### 3.4 依赖与顺序

- 前置关系写 `dependsOn`（任务和设计都可以作前置）；未完成的前置会阻止任务开始，检查失败或取消不算满足（`modules/coordination.md` 第 1 节）。
- 能并行的不连线。只有在后一件必须读到前一件的产物时才写依赖。
- 一批任务按阶段排：先打通主链路，再补齐，再加固。不建依赖链超过 3 层的批次；超过时中间插一个人工确认点。
- 同一批里不能出现两个任务写同一路径；有重叠就合并或加依赖。

### 3.5 首批任务数

| 层 | 初始数量 | 说明 |
| --- | --- | --- |
| 项目 | 频道 2 到 7 个（偏好，不校验） | 见 2.2 |
| 每个频道 | 2 到 4 个，默认 3（偏好，不校验） | 最好有 1 个能马上开始（无前置） |
| 整个提案 | 约 24 个以内（偏好，不校验） | 超过时只保留未完成的和阻塞主链路的，其余放入「待排」说明 |
| 子任务 | 首批不拆（偏好） | 任何执行者开工后都可以用 `task_create` 按需创建 |

首批任务只来自有依据的工作：文档里的未决事项、代码里的缺口、历史里没做完的线索、用户明确说的目标。没有依据的不凑数。

### 3.6 从已有材料继承

| 来源 | 变成什么 | 状态 |
| --- | --- | --- |
| 文档里的路线图、第一版范围、待确定事项 | 路线图条目变任务；待确定事项变「待决定」任务或决定记录草稿 | 任务为待办，决定为草稿 |
| 代码里的 TODO、FIXME、`fatalError`、空实现 | 同一频道、同一主题合并成一个任务，引用文件和行 | 待办 |
| 提交记录（最近 200 条） | 近期活跃的路径决定频道和 `owner`；回退、wip 提交提示未完成的线 | 不直接成任务，作为依据 |
| Issue、PR、未合并分支 | 每个未关闭的分支或 PR 一个任务，写明分支名和状态 | 待办或评审中 |
| Claude Code、Codex 等对话 | 结尾仍在讨论、报错、等待回答的线程变任务；明确的结论变决定记录；反复出现的约定变上下文条目 | 任务为待办；决定、上下文为草稿 |
| 现有文档文件 | 登记为上下文，状态为已采用；每个频道已定文档不超过 7 份 | 已采用 |

每条继承来的内容带来源（工具、会话 ID 或文件行、日期）。无法确认是否仍在做的，用提问卡片问，最多 3 张，其余按「待办」处理并标注。

### 3.7 谁决定什么

| 事项 | 总负责 | 频道负责人 | 执行者 | 人 |
| --- | --- | --- | --- | --- |
| 频道结构、paths、owner | 提议 | 可建议调整 | 否 | 接受 |
| 首批任务 | 提议 | 补充本频道 | 否 | 接受 |
| 进一步拆子任务 | 否 | 创建、排序、派发 | 发现超大时提出，不自行创建 | 可改 |
| 跨频道依赖 | 决定 | 提出 | 经黑板上报 | 确认 |
| 派发 | 按人的要求 | 本频道内 | 否 | 要求 |
| 验收、关闭 | 核对证据 | 核对 | 提交候选 | 最终 |

**已撤销：** 频道负责人专属权限及 `splitAllowed` 已删除，任何运行都能 `task_create`、`task_update`（不含 `done`、`review`）、`task_dispatch`、`task_send`；下面的表只是分工习惯，不是权限。（旧文：频道负责人仍不是常驻会话（D7），建出的任务停在待办，由总负责派发。

## 4. 新老仓库与引导

### 4.1 判断规则

不再数「已登记文件」。Host 提供一个只读探测 `probeRepo`，返回：

| 信号 | 取值 |
| --- | --- |
| 受版本管理的非样板文件数 | `git ls-files`，排除 `.work/`、隐藏文件、README、LICENSE、CHANGELOG 等 |
| 一级源码目录 | 含 `src`、`ios`、`packages`、`app` 等，或任意含源文件的子目录 |
| 提交数 | `git rev-list --count HEAD` |
| 本机 CLI 对话数 | 按工作目录匹配 |

任一成立即为老仓库：文件数不少于 5；提交数大于 3；有源码目录；有本机对话。判断结果只决定默认路径，页面上随时可切换。

### 4.2 两条路径的产出

| | 老仓库 | 新仓库 |
| --- | --- | --- |
| 入口 | 先让用户选材料，不先问想做什么；用户目标可选填，作为排序依据 | 先问想做什么 |
| 总负责的任务 | `project_plan`：读代码、文档、提交、历史，提出整棵树 | 先提议频道骨架（2 到 3 个）和第一批任务（每频道 1 到 2 个），不是单个任务 |
| 产出 | 频道、首批任务、上下文登记、决定草稿、`owner` 建议 | 同左，规模更小 |
| 用户选了「搭好项目脚手架」 | 目标作为约束进入 `project_plan`：脚手架已存在的部分标记完成或跳过，不能把整个流程压成一个任务 | 脚手架成为其中一个任务，另有读文档、定方案类任务 |
| 接受之后 | 不自动派发 | 同左 |

`first_work` 意图仅保留给「用户明确只想先做一件事」的情况，并改为用户主动选择，而不是新仓库的默认。

### 4.3 右侧预览显示什么

引导的右侧在每一步之后展示当前结果，不等到最后：

| 步骤 | 右侧显示 |
| --- | --- |
| 选材料 | 材料清单与数量（文件数、提交数、对话数） |
| 总负责分析中 | 阶段进度；读到的目录结构 |
| 提案提交后 | 频道树，每个频道显示路径、负责智能体；其下是首批任务和依赖线；来自继承的条目标注来源 |
| 接受后 | 实际写入的节点，与工作台项目页一致；总负责的汇报 |

## 5. 配置与参数

### 5.1 现有配置

| 配置 | 位置 | 对拆解与执行的影响 |
| --- | --- | --- |
| `coordinatorId` | `.work/project.yaml`，`Project` | 谁做总负责 |
| `checks`、`setup` | `Project` | 任务完成前的命令检查；新工作树的准备命令 |
| `maxParallelRuns`、`runMaxHours`、`turnIdleTimeoutMin` | `Project`（`packages/contracts/src/objects.ts`） | 并发上限、单次 Run 时长、静默超时；任务大小的上界依据 |
| `baseBranch`、`mergeStrategy` | `Project` | 合并去向和方式 |
| `skillsDir`、`language` | `Project` | 项目技能目录；提示语言 |
| `paths`、`owner`、`docs`、`summary`、`acceptance` | 频道 `Area` | 边界、默认负责人、注入资料 |
| `policy.worktreeIsolation`、`adversarialGate`、`autoInjectPinnedDocs` | 频道 `policy`，`nodes.yaml` 元数据 | 隔离、跨模型审查、置顶文档注入 |
| `goal`、`acceptance`、`parentId`、`assignee`、`dependsOn` | `Task` | 任务本身；`dependsOn` 当前只能手工写 `nodes.yaml`，命令不支持 |
| `role`、`runtime`、`model`、`effort`、`serviceTier`、`isolation`、`maxConcurrent`、`skills`、`mcp`、`instructions` | `Agent`，`agents.yaml` | 谁来做、怎么做、并发多少 |
| 引导草稿：`goal`、`focus`、`template`、`briefText`、`coordinatorAgentId` | 引导状态（`packages/contracts/src/onboarding.ts`） | 用户说明的目标 |
| 节点数 3–7、任务数 4–10 | 原写死在 `prompt.ts` 的 `proposalShape`（已改为读 `planning`，见 5.2） | — |
| 首件工作只含 1 个任务 | `onboardingFirstWorkPrompt` 与 `onboardingFirstWorkValid`；现在只在人明确选「只先做这一件事」时使用 | 新仓库默认走 `project_plan` |

### 5.2 规划配置（已实现，除标注外）

放在 `project.yaml` 的 `planning` 块，由 Host（`resolvePlanning`）读取后只作为偏好注入提示，不再校验提案；设置页「项目」里的「规划与拆解」可改，默认值不需要设置。键名用驼峰（`tasksPerArea.initial`），数字有范围限制，手改文件写出非法值时回落到默认。

| 参数 | 默认 | 含义 |
| --- | --- | --- |
| `planning.areas.min` / `max` | 2 / 7 | 频道数范围 |
| `planning.areas.maxDepth` | 2 | 频道嵌套层数 |
| `planning.tasksPerArea.initial` | 3（范围 2–4） | 每个频道首批任务数 |
| `planning.tasks.maxTotal` | 24 | 提案任务总数的偏好（提示里的参考，不校验） |
| `planning.tasks.maxHours` | `runMaxHours / 2` | 单任务预计时长的偏好，写进提示 |
| `planning.splitDepth` | 1（首批尽量不拆子任务） | 提案内任务层数的偏好 |
| `planning.inherit.sources` | `docs, todo, git, claude, codex` | 继承的来源，可逐项关闭。`issues`、Antigravity、OpenCode 未实现；`claude`、`codex` 是 `cli-history` 按 CLI 拆开。`docs` 只让提示提醒读文档，文档本身由总负责读 |
| `planning.inherit.gitLogLimit` | 200 | 读取的提交数 |
| `planning.inherit.cliSessionLimit` | 30 | 每个 CLI 读取的对话数 |
| `planning.inherit.cliSessionMaxAgeDays` | 90 | 只读最近的对话 |
| `planning.requireSource` | true | 继承来的任务必须带来源。**未实现**：`source` 可填但不强制 |
| `planning.autoDispatch` | false | 接受后不自动派发；打开后只派发没有前置、且有可执行负责人的任务 |
| `planning.review.crossModel` | true（有两个可用 CLI 时） | 审查交给另一个模型。**未实现** |
| `area.policy.splitAllowed` | — | **已删除（2026-12-08）**：任何运行都可以创建任务 |

## 6. 技能与提示

技能的整体设计、审计与已落地的改写见 [内置技能](../modules/skills.md)；以下 6.2 的技能改动已按该文档实施，6.1 的独立方法段改为精简后写进 `prompt.ts`（打包清单未改）。

### 6.1 新增一份方法段

在 `packages/real-host/src/coordination/prompt/` 增加 `plan-method.md` 与 `plan-method.en.md`，由 `proposalPrompt` 和 `onboardingFirstWorkPrompt` 引用，并带入第 5 节的参数。内容为：材料读取顺序、频道划分规则（2.2）、任务构成（3.2）、拆分判据（3.3）、依赖（3.4）、数量（3.5）、继承（3.6）、提交前自检（第 7 节清单）。`proposalShape` 里写死的数字改为参数。

### 6.2 按文件的改动

| 文件 | 改动 |
| --- | --- |
| `resources/skills/align-coordinator/SKILL.md` | 增加「拆解方法」一节，链接到 `references/decompose.md`（内容为本文第 2、3 节的精简版）；增加「继承已有材料」流程；提交前自检；删除「提议结构」一节里只读的重复提示，改为引用方法段 |
| `resources/skills/align-channel-worker/SKILL.md` | 增加「发现任务过大」：执行者不自行建任务，用 `task_ask` 或 `board_post(kind: handoff)` 上报并写明建议的拆分；任务完成时把新发现的待办写进 `task_done` 的摘要 |
| 新增 `align-channel-owner` 或在 `align-core` 第 1 节单列 | 频道负责人规程：读频道 `summary` 与未完成任务，按 3.3 创建子任务、排依赖、派发给执行者、在汇合点核验。并如实写明当前是否常驻 |
| `resources/skills/align-core/SKILL.md` | 第 1 节把 L2 的「拆成子任务」改成与实际权限一致；增加任务构成与拆分判据的一句话版 |
| `resources/skills/align-context-curator/SKILL.md` | 增加「把历史对话中的结论整理成决定草稿」的步骤和来源标注规则 |
| `prompt/runtime.md` | 增加一行：发现任务过大或有遗漏的前置，先上报，不要直接放大改动范围 |

### 6.3 每一步用哪个工具

| 步骤 | 工具 | 说明 |
| --- | --- | --- |
| 读现状 | `brief_get`、`area_list`、`task_list`、`agent_list`、`context_health` | 不重复创建已有的频道和任务 |
| 引导首轮提案 | `plan_propose` | 任何运行随时可用；进入待处理，人接受后写入 |
| 人说「开始做」后在会话中补建 | `area_create`、`task_create`（加 `--depends-on`）、`task_dispatch` | 只在人要求时派发 |
| 频道内持续拆分 | `task_create`（`--parent`）、`task_dispatch` | 任何运行 |
| 过程中的协调 | `task_send`、`board_post`/`board_claim`/`board_read` | 都可用；需要大家看到的用黑板 |
| 沉淀决定与上下文 | `task_decision`、`context_register`（草稿）、`brief_update` | 来自历史的结论一律先是草稿 |
| 核验与汇报 | `task_get`、`report`、审查技能 | 自报完成不等于完成 |

## 7. 验收

### 7.1 拆解检查清单

提案提交前由总负责自检，Host 校验其中可机器判断的部分（标 ★），不通过时作为 `ProposalRejected` 的信息退回。

1. ★ 每个频道至少有一个任务，且至少一个无前置。
2. ★ 频道 paths 互不相交，并且在仓库里存在。
3. ★ 每个任务有 `acceptance`，且包含至少一条可核对的条目；不能是「完成」「实现」之类。
4. ★ `dependsOn` 指向存在的任务，无环，链长不超过 3。
5. ★ 同批任务没有写入同一路径。
6. ★ 数量在第 5.2 节范围内。
7. 每个任务一个负责人，结果可由他人独立核对。
8. 继承来的任务有来源；没有依据的没有凑数。
9. 没有把「搭脚手架」「整理代码」之类的大块塞进一个任务。
10. 摘要两句话以内说明了结构依据，没有 JSON。

### 7.2 示例：「AI 相机」

读取了 `ios/AICamera/` 下的 6 个目录（共约 4100 行）、`ios/project.yml`、`AI相机-JEV产品与技术方案.md`（第一至第四阶段、第 11 节十项待确定事项）。工程没有测试目标，没有预拍缓冲，只有一次提交。以下是候选，不是已落地。

| 频道（paths） | 负责与隔离 | 首批任务（含验收要点） |
| --- | --- | --- |
| #相机采集 `ios/AICamera/Camera/**` | 工作树隔离 | 1. 真机验证预览与拍照主链路：在 iPhone 上完成取景、对焦、保存，记录帧率；2. 实现 1–2 秒低分辨率预拍环形缓冲，验收为触发后能取回快门前最近 N 帧并有单元测试；3. 补齐 Wide/Tele 镜头切换与能力发现，验收为不支持的设备降级而不崩溃（依赖 1） |
| #智能决策 `ios/AICamera/Intelligence/**` | 隔离；审查门禁开启（涉及用户数据上传） | 1. 为 `CameraState` 到 JEV 的请求与回退写单元测试，验收为断网、超时、低置信度时回退到本地规则；2. 把 JEV 调用改为经服务端代理，App 只上传派生状态，验收为客户端不含密钥；3. 参数变化冷却与限幅，验收为连续 100 帧内曝光写入不超过规定次数（依赖 1） |
| #Look 引擎 `ios/AICamera/Looks/**` | 隔离 | 1. 校对 8 套 Look 与方案的 4–6 套范围，确定去留并写决定记录；2. 预览与成片一致性对比，验收为同一帧预览与导出的亮度、色彩差在阈值内；3. 保存配方与模型版本，验收为从记录能还原同一成片（依赖 2） |
| #相册与存储 `ios/AICamera/Library/**` | 隔离 | 1. 保存原图、配方、模型版本到同一记录，原图永不被覆盖，有单元测试；2. 相册里原图与成片对比、撤销到原片 |
| #界面与设置 `ios/AICamera/UI/**`、`Settings/**`、`Design/**` | 隔离 | 1. 把「为什么这样拍」卡片接到真实决策结果，验收为每次自动动作都有可读解释；2. 设置页增加自动程度开关，默认仅建议不自动写入（对应方案 §11） |
| #应用壳与工程 `ios/AICamera/App/**`、`ios/project.yml` | 隔离 | 1. 拆分 500 行的 `CameraModel`，验收为行为不变并有回归测试；2. 为工程添加测试目标和 CI 构建命令，写入项目 `checks` |
| #产品方案 `AI相机-JEV产品与技术方案.md`、`design/` | 不隔离，不派发代码任务 | 1. 把方案第 11 节十项待确定事项逐项变成决定记录草稿（JEV 接入方式、云端视觉、首批机型、首批场景、自动程度等），供人确认；2. 登记方案文档为已采用的上下文，并核对其中「待验证」的状态 |

合计 7 个频道、15 个任务，依赖 4 条；7 个频道均有至少一个可立即开始的任务。因为没有对话历史和 TODO，所有任务来源标为「方案文档第 8、11 节」「代码缺口」。若用户只想做第一阶段，可只保留前四个频道。

### 7.3 回归判据

对「AI 相机」重新跑引导：不再走新仓库路径；提案至少 5 个频道、10 个任务；每个任务有验收；没有两个任务写同一路径。

## 8. 实施清单

按顺序，每项独立可测，且先于后项。状态一栏：已实现 = 代码与行为测试已有（`pnpm verify` 范围内），不等于在真实 CLI 上长期验证。

| 编号 | 项 | 状态 |
| --- | --- | --- |
| 1 | **修判断**：只读探测仓库自己的文件，`repoKind` 读它（`packages/real-host/src/workspace/repo-kind.ts`、`packages/contracts/src/repo-kind.ts`） | 已实现（提交记录与本机对话两个信号未并入，只看文件） |
| 2 | **去强制**：新仓库和老仓库说出目标后都走 `project_plan`，目标作为约束写进提示；`first_work` 只在人勾选「只先做这一件事」时使用，`onboardingFirstWorkValid` 只校验这一种 | 已实现 |
| 3 | **扩提案结构**：任务加 `goal`、`dependsOn`、`parentId`、`assignee`、`source`，频道加 `owner`、`worktreeIsolation`；`acceptProposal` 写入这些字段，依赖和父任务按先后顺序落盘，`source` 并入任务正文的「来源」行 | 已实现 |
| 4 | **加校验**：id 唯一、依赖无环且不超过 3 层、频道路径互不重叠（父子除外）、负责人存在、数量落在 `planning` 之内、每个频道至少一个能马上开始的任务、验收不能只写「完成」；一次返回全部问题。**不做**：路径是否真实存在（新仓库的路径还不存在）、同批任务路径检查（由频道路径不重叠保证） | 已实现 |
| 5 | **方法段与参数**：`planning` 块与 `resolvePlanning`，提示里的数字来自它。**未做**：独立的 `prompt/plan-method.md`（方法段仍在 `prompt.ts`，打包清单未改） | 已实现（独立文件未做） |
| 6 | **命令补全与权限**：`task.create --depends-on`、`area.create --summary --worktree-isolation`；频道负责人在自己频道内建任务；`task.send`/`task.wait` 归总负责；`task.update` 拒绝执行者设 `done`/`review`；审查结论命令 `review.verdict` | 已实现 |
| 7 | **技能更新**：按 6.2 修改技能，新增 `align-channel-owner` | 已实现（技能为英文，回复语言跟随项目） |
| 8 | **继承来源**：只读摘要 Claude Code、Codex 本机对话、提交与未合并分支、TODO/FIXME，按 `planning.inherit` 的数量、天数限制和字符预算内联进规划提示（不生成摘要文件），去掉疑似密钥；引导页选的来源只管这一轮 | 已实现（`issues`、Antigravity、OpenCode 未做） |
| 9 | **引导界面**：材料选择页决定读哪些来源；接受后右侧预览显示已建的频道和任务。**未做**：预览里的依赖线和来源标注 | 部分 |
| 10 | **行为测试**：夹具仓库（TODO、提交、分支、本机对话）与受控 CLI 断言提案被校验、被写入、被限制；不断言提示原文 | 已实现（7.3 的 AI 相机回归未跑） |

## 9. 与现有文档的关系

- 修订：[首次使用与项目搭建](onboarding.md) 第 2.1、5 节（判断规则、`first_work`、材料读取）。
- 补充：[协作与监督](../modules/coordination.md) 的拆解部分、[上下文管理方法](../../apps/docs/context-method.md)。
- 未决：频道负责人是否做成常驻会话，仍按 `launch-plan.md` 的安排；本文只要求先开放创建任务的权限。
