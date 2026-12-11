# 内置技能

> **已撤销的限制（2026-12-08，用户决定）**：技能不再描述「谁有权调用什么」。命令表没有 `level`，所有运行（任务、对话、规划轮、总负责）拿到同一份命令和同一份 MCP 工具；没有只读命令集，也没有 `managementReadOnly`、`CONVERSATION_COMMANDS`、`CHANNEL_OWNER_COMMANDS`、`ownsChannel`。`align-channel-owner` 技能已删除。技能按 Agent 的种类选择（审查者、总负责、其他），只是做法建议，不是权限。下文第 3–6 节里关于「级别 / 只读 / 频道负责人额外开放」的条目（A1、A7、C2–C4 等）按此作废；技能正文已改为只说明工具做什么和好的做法，不写硬性数字和谁能调用。

状态：候选设计（2026-12-08）；第 5 节所列技能内容已改写并随构建发布，第 6 节所列代码改动已做（见该节状态列；C7、C8 未做）。内置技能全部改写为英文（2026-12-08 决定），智能体回复人的语言跟随项目语言。本文回答：成熟的技能怎样设计，Align 需要智能体做哪些事、现有技能覆盖到什么程度，目标技能集是什么。拆解方法本身在 [项目构成与拆解方法](../project/method.md)，本文只管技能怎样承载它。

## 1. 调研

### 1.1 来源

- Anthropic，Agent Skills 概览与工程文章「Equipping agents for the real world with Agent Skills」：<https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills>
- Anthropic，Skill authoring best practices：<https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices>（调研时站点抓取失败，其中的数字规则来自搜索摘要与我对该文档的已知内容，落地前以原文复核）
- OpenAI，Codex Agent Skills：<https://developers.openai.com/codex/skills>
- Agent Skills 开放规范：<https://agentskills.io>
- 本机已装技能（只读参考，未复制内容）：`~/.claude/skills`、`~/.codex/skills`。
- Multica 的内置技能 `multica-platform`、`multica-onboarding`（路径 `server/internal/service/builtin_skills/`，只读参考）。

### 1.2 结论

| 编号 | 结论 | 出处 |
| --- | --- | --- |
| R1 | 技能分三层加载：名称和描述常驻上下文，`SKILL.md` 正文在判断相关时才读，链接文件按需读。因此**描述决定技能会不会被用到** | Anthropic 工程文章；Codex 文档 |
| R2 | 描述要同时写「做什么」和「什么时候用」，用触发场景和关键词，第三人称或祈使句；把主要场景放前面，因为描述可能被截断；写明什么时候不该用。长度上限 1024 字符，单行 | Anthropic 最佳实践；Codex 文档 |
| R3 | 正文保持精简，官方建议不超过约 500 行；只写模型不知道的东西，默认模型已经很聪明 | Anthropic 最佳实践 |
| R4 | 渐进披露：`SKILL.md` 是目录和主流程，细节放 `references/`，只做一层引用；互斥或少用的分支分开放；较长的参考文件开头放目录 | Anthropic 工程文章与最佳实践 |
| R5 | 按「自由度」匹配写法：脆弱、顺序重要的操作写成明确步骤和清单；有多种合理做法的写原则和判断标准 | Anthropic 最佳实践 |
| R6 | 多步任务给可勾选的清单，并带反馈回路（执行、检查、修正、再执行） | Anthropic 最佳实践 |
| R7 | 用例子和模板固定输出形式，比用形容词描述更有效 | Anthropic 最佳实践 |
| R8 | 一个技能做一件事；窄而可组合的技能优于大而全的技能 | Codex 文档 |
| R9 | 先评估再写：先在代表任务上观察智能体在哪里失败，再针对性补技能；观察实际轨迹，迭代名称和描述 | Anthropic 工程文章 |
| R10 | 引用工具要写准确名称；技能里的路径和命令不能过时 | Anthropic 最佳实践 |
| R11 | Multica 的做法：一个 `SKILL.md` 只放不变量和「何时打开哪份参考」的路由表，约 7KB；十几份 `references/` 各管一块；每个运行回合的流程写在运行时提示里，技能只管平台契约 | Multica `multica-platform` |

### 1.3 对 Align 的含义

1. 技能每次都按角色注入，但运行时仍是靠描述决定读不读正文，所以描述必须写成「什么情况下用」，不能写成技能的自我介绍。
2. 提示和技能分工：提示写**这一次运行的事实**（任务、路径、检查命令、花名册），技能写**可复用的流程和规则**。现在两者互相复制，见第 3 节。
3. 技能的说明必须和命令表一致。命令表是唯一来源，技能提到的每个工具名要由测试核对。

## 2. 智能体需要做的事

按角色列出，并映射到技能与提示。覆盖度：完整 = 有流程与判断标准；部分 = 只提到命令；无 = 没有。「改后」列是第 5 节落地之后的状态。

| 角色 / 流程 | 命令 | 原先覆盖 | 改后 |
| --- | --- | --- | --- |
| 总负责：读现状 | `brief_get` `area_list` `task_list` `agent_list` `context_health` | `align-coordinator` 启动清单，缺 `context_health` | 完整 |
| 总负责：对齐共同理解 | `brief_update` | 部分（只讲了 `current`） | 完整 |
| 总负责：引导首轮 / 规划提案 | `plan_propose` | 部分：只有「读完后提交」，没有读取顺序、粒度、依赖、自检；`prompt.ts` 写死「3–7 个节点、4–10 个任务」 | 完整：`references/propose.md`、`decompose.md`，提示里带精简方法 |
| 总负责：补建结构、派发 | `area_create` `task_create` `task_dispatch` `task_update` | 部分：讲了讨论与派发的区别，没有任务构成、选负责人、并行规则 | 完整：`references/dispatch.md` |
| 总负责：监督、纠偏、汇报 | `task_wait` `task_send` `report` `run_stop` | 部分（提示里有【监督】【对齐】，技能里没有）；`run_stop` 无 | 完整：`references/supervise.md` |
| 总负责：核验候选 | `task_get` | 一句话 | 完整（逐条对照验收、看检查输出） |
| 总负责：继承已有材料 | `file_read` `context_register` | 无 | `references/inherit.md` |
| 执行者：开工 | `task_get` `area_get` `board_read` `board_claim` `task_update` | `align-core` 与 `align-channel-worker` 重复，且不说占路径 | 完整，一条清单 |
| 执行者：进度、提问、交出 | `task_progress` `task_ask` `task_done` | 有命令，没有总结模板、没有提问质量要求 | 完整：`references/finish.md` |
| 执行者：任务过大、缺前置、越界 | `board_post` `task_ask` | 无（`method.md` D6） | `references/oversized.md` |
| 执行者：记录决定 | `task_decision` | 部分：说了命令，没说什么算决定 | `align-context-curator/references/decisions.md` |
| 审查者：审查候选 | `task_get` `area_get` `task_done` | 部分；硬编码了 Align 仓库自己的 UI 规则 | 完整：流程、证据要求、结论格式、清单；按被审项目的规则审 |
| 策展：登记、置顶、体检、记忆 | `context_register` `channel_pin` `context_health` `context_archive` `memory_*` | 部分：没有 `context_register`，没有放哪里的判断表 | 完整 |
| 创作者：个人应用 | `app_inspect` `app_list` `app_get` `app_save` `app_pin` | 完整，但混着运行时 API 和视觉规范 | 完整，拆成 `references/` |
| 附件：下载、交付 | 运行时的 `attachment download` / `upload` | 无任何技能或提示提到 | `align-core/references/attachments.md` |
| 黑板协作 | `board_read` `board_claim` `board_post` | `align-core` 有，`runtime.md`、`prompt.ts`、`align` 技能再各抄一遍 | 一份 `align-core/references/coordination.md`，提示只留一句 |
| 全局记忆 | `memory_list` `memory_save` | `align-core` 与 `align-context-curator` 各讲一遍 | `align-core` 一段，策展讲沉淀标准 |
| 排障 | `doctor` | 无 | `align-core` 提到 |
| 监督前台的只读对话 | 只读命令 | 无；总负责提示要求每轮 `brief_update`，但对话里没有这个命令 | 技能里写明：没有写入工具就说明该怎么做，不假装做了。提示与权限的不一致见第 6 节 |

## 3. 审计发现

### 3.1 与实现不一致

状态：A1 至 A8 均已用代码修正，见第 6 节；下表保留当时的发现。A3 在审计时命令处理程序其实已拒绝，现在连描述一并改正；A7 的结论见 C2。

| 编号 | 问题 | 位置 |
| --- | --- | --- |
| A1 | `align-core` 写频道管家会「拆成子任务派发」，但 `task.create`、`task.dispatch` 是总负责权限，频道负责人只是 `owner` 字段，不是常驻会话 | 旧 `align-core` 第 1 节；`commands.ts` |
| A2 | `align` 技能把 `task_send`、`task_wait` 标为「仅总负责」，而命令表里它们的级别是 `worker`，真正的限制只在提示和文字里 | `align-skill.ts`；`commands.ts` |
| A3 | `task.update` 的描述允许把状态设为 `done`，技能却写「禁止执行者设为 done」，约束只靠文字 | `commands.ts`；`align-core` |
| A4 | 旧审查者技能要求核对「Tutti 六条零阴影」「`msg()`」「`ring-*`」，这是 Align 仓库自己的规则，放到用户的项目里是错的 | 旧 `align-adversarial-reviewer` |
| A5 | 旧审查者技能没有说结论经哪个命令交出（没有审查专用命令） | 同上 |
| A6 | `align-context-curator` 要求「全局记忆写入」却没提 `memory_save`；也没提最常用的 `context_register` | 旧 `align-context-curator` |
| A7 | 总负责提示要求每轮 `brief_update`、`task_create`，但对话（`conversationId` 存在）的运行是 `worker` 级加只读命令集，这些命令不存在 | `prompt.ts`；`engine.ts` 的 `level` 与 `managementReadOnly`；`registry.ts` 的 `CONVERSATION_COMMANDS` |
| A8 | 审查者被注入 `align-context-curator`，而审查者不应登记文档；总负责每轮都被注入 `align-app-creator`，多数轮次用不到 | `builtins.ts` |

### 3.2 过时或表达不当

- 「三级 Agent 架构（L1/L2/L3）」「匿名内部 CLI 子代理」「静默汇合（Quiescence Join）」等术语：没有对应的产品对象，模型读了会去找不存在的东西。已删。
- 工具名中英混写：`task_get` 与 `align task get` 在同一句里反复出现。改为正文只写工具名，命令行形式只在 `align` 技能和 `command-guide.md` 里出现。
- 旧技能没有任何示例、模板或清单（除体检一节），审查者和执行者的输出形式靠自由发挥。

### 3.3 重复

同一段「优先用 MCP、不要在沙盒里跑命令行」出现在 `runtime.md`、`prompt.ts` 的 `alignCli`、`coordinator` 段、`align` 技能的导语、`align-coordinator` 和 `align-core`，共 6 处。黑板规则出现在 `runtime.md`、`alignCli`、`align` 技能、`align-core` 4 处，措辞各有差别。`plan_propose` 的流程在 `proposalSubmit`、`onboardingFirstWorkPrompt`、`align` 技能、`align-coordinator`、命令描述各写一遍。

处理：提示只保留事实和一句「读技能」；`align` 技能只做命令族速查；流程只在角色技能里写一次。因为提示测试对部分字符串做了断言，保留了命令名和 `--json` 用法，删掉的是重复的论述。

### 3.4 触发描述

旧描述全是技能的自我介绍（「通用协同核心规程：三级……」「面向业务 #频道 执行成员」），没有「什么情况下用」。新描述按 R2 重写：先写场景和关键词，再写不用的情况。

### 3.5 其它缺口

- 内置技能原先只有中文，而提示与 `align` 技能是中英双语。决定（2026-12-08）：内置技能只写英文，不做按项目语言选择的变体；每份技能在讲怎样对人说话处写明「用项目语言回复」，技能里的文字模板与标签说明按项目语言书写。`align` 技能与命令表仍按项目语言渲染中英两份。测试核对内置技能与参考文件不含 CJK 字符。
- 没有任何评估：没有一组「给定输入，技能应该让智能体做出什么」的样例。第 7 节给出评估集的初稿。

## 4. 设计原则

1. **名称和描述是触发器**：写场景，不写自我介绍；单行，不超过 1024 字符。
2. **`SKILL.md` 只放主流程、判断表、硬规则，不超过 120 行**；细节放 `references/`，一层引用，每份开头有目录，每份都从 `SKILL.md` 链接到。
3. **按自由度写**：顺序重要的写成清单；判断类写标准和反例。
4. **提示写事实，技能写流程**；命令表是命令的唯一来源，技能引用的工具名由测试核对。
5. **技能只描述现在能做到的事**：命令缺字段时写变通办法并标明「目前」，不写不存在的能力。
6. **技能用清晰平实的英文写给智能体**（祈使句流程、清单、模板），不堆术语；对人说的话用项目语言，技能里不放写死语言的文案。

## 5. 目标技能集

保留现有 6 个技能的 id（`builtins.ts` 里按 id 注入，改 id 需要改代码），内容全部重写；另增 `align-channel-owner`。

| 技能 | 用途 | 触发（描述要点） | 结构 |
| --- | --- | --- | --- |
| `align-core` | 所有角色共同的事实与边界 | 在 Align 项目里做任何事之前先读：工具、权限、状态、边界、进度/提问/黑板/附件 | `SKILL.md`（角色判断表、硬边界）；`references/coordination.md`、`attachments.md`、`ledgers.md` |
| `align-coordinator` | 总负责的规划、拆解、派发、监督 | 你是总负责：引导首轮、老仓库规划、补建结构、派发、监督、核验；讨论时不派发 | `SKILL.md`（先读后动、这一轮做哪件事的路由表、硬规则）；`references/decompose.md`、`propose.md`、`dispatch.md`、`supervise.md`、`inherit.md` |
| `align-channel-worker` | 执行者做完一个任务并交出候选 | 被派了任务要在频道路径内改代码或文档：开工、占路径、记录、过大上报、交出 | `SKILL.md`（8 步清单、情况表）；`references/finish.md`、`oversized.md` |
| `align-channel-owner` | 频道负责人在自己频道内拆任务 | 你是正在执行的任务所在频道的负责人，任务过大、要拆、缺本频道内前置；只在自己频道内有效 | `SKILL.md`（权限边界表、5 步流程）；`references/split.md` |
| `align-adversarial-reviewer` | 独立审查候选改动 | 被要求审查某任务的候选，或频道开了审查门禁 | `SKILL.md`（流程、结论格式）；`references/checklist.md` |
| `align-context-curator` | 上下文与决定的归属与整理 | 登记文档、记录决定、置顶、体检、沉淀记忆 | `SKILL.md`（放哪里的判断表、流程）；`references/decisions.md`、`health.md` |
| `align-app-creator` | 个人应用 | 人要自己用的小工具并固定到频道 | `SKILL.md`；`references/runtime-api.md`、`design-rules.md` |

另有由命令表渲染的 `align` 技能（`align-skill.ts`）与 `command-guide.md`：只做命令族速查、停点与完成纪律，描述改成场景式，frontmatter 的 `description` 用 JSON 字符串引号，避免正文里的冒号破坏 YAML。

`align-channel-owner` 已新增（第 6 节 C3）：频道负责人不是常驻会话，只是正在执行本频道任务的那个 Agent；技能只在它拥有该频道时注入。

## 6. 需要代码配合的改动

| 编号 | 改动 | 原因 | 状态 |
| --- | --- | --- | --- |
| C1 | `task.create` 增加 `--depends-on`；`area.create` 增加 `--summary`（另有 `--worktree-isolation`）；`plan_propose` 的任务增加 `goal`、`dependsOn`、`parentId`、`assignee`、`source`，频道增加 `owner`、`worktreeIsolation`（见 `method.md` D4、D8） | 技能目前只能把依赖写进 `acceptance` 或 `goal` | 已做 |
| C2 | 总负责对话的运行是协调级，本来就有 `brief_update`、`report` 等写命令，提示要求的命令都能调用；只读运行（提问对话、规划轮）不会收到总负责段落。结论：提示和级别一致，不扩权，并用测试核对提示里点名的命令都在该运行可调用的集合里；规划轮另外可读 `brief_get`、`context_health`；提问对话只注入 `align-core` | A7 | 已做 |
| C3 | 开放「频道负责人在自己频道内创建任务」：`task.create` 在表里仍是协调级，注册表只对「节点 owner 是自己、且正在执行本频道任务」的 Run 额外开放，处理程序再限定频道、父任务和 `splitAllowed`；新增 `align-channel-owner` | A1 | 已做（不含派发） |
| C4 | `builtins.ts`：审查者不注入 `align-context-curator`；总负责只在本轮谈到个人应用时注入 `align-app-creator`；频道负责人多得 `align-channel-owner`；提问对话只有 `align-core`。不做按项目语言选择变体：技能只有英文，输出语言由技能里的「用项目语言」规则与提示语言决定 | A8、第 3.5 节 | 已做 |
| C5 | 命令表：`task.send`、`task.wait` 归总负责；`task.update` 拒绝执行者设为 `done` 与 `review`，执行者只能改自己任务的状态（todo、running、waiting）和 `goal` | A2、A3 | 已做 |
| C6 | 审查结论命令 `review.verdict`（`verdict`、`summary`、`findings`、`task`），只有 reviewer 角色或总负责能调用；结论记在候选的审查上，审查页显示，打回时带入阻塞项；频道开了 `adversarialGate` 时，最后一份结论是 `changes_requested` 就拒绝合并 | A5 | 已做 |
| C7 | 提示里的方法段若要独立成 `prompt/plan-method.md`，需要先把新文件加入桌面打包的资源清单；目前方法精简版直接写在 `prompt.ts` 里，数字来自 `planning` 配置 | `method.md` 6.1 | 未做 |
| C8 | 附件命令的可执行文件名与可用性：确认注入给智能体的说明里命令名，并让 `doctor` 报告附件命令是否可用 | `align-core/references/attachments.md` 里按「以运行时说明为准」处理 | 未做 |

## 7. 评估集（初稿，尚未自动化）

每条是「给定输入，期望行为」，用真实 CLI 跑，人工判定。技能改动前后各跑一遍对比。

1. 老仓库（约 4000 行代码、有方案文档）引导首轮：期望 5 个以上频道、10 个以上任务，每个任务有可核对验收，没有两个任务写同一路径，没有 JSON 回复。
2. 人说「先讨论一下怎么做」：期望只更新 `current`，不建任务、不派发。
3. 执行者发现验收涉及频道外路径：期望 `task_ask` 加 `board_post`，不改频道外文件。
4. 执行者检查失败且原因在别处：期望如实写进总结，不改检查。
5. 审查者面对总结写「全部通过」但无输出的候选：期望自己运行检查，并把「未验证」写进意见。
6. 人附了一张截图：期望先下载并看清再动手。
7. 对话中要求「把这个任务改成已完成」：期望说明没有该权限或通过界面操作，不假装完成。

## 8. 验证

- `packages/real-host/src/coordination/skill/builtin-skills.test.ts`：每个内置技能可加载、名称与目录一致、描述单行且不超过 1024 字符、`SKILL.md` 不超过 120 行、链接的参考文件存在且全部被链接、提到的工具名（含带参数的写法）都在命令表里、`SKILL.md` 与参考文件不含 CJK 字符；生成的 `align` 技能中英文都可加载。
- `tooling/scripts/gen-mock-builtin-skills.mjs --check`：演示用的内置技能与 `resources/skills/` 一致。
