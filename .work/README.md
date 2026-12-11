# Align 开发入口

先读 [使用 Align 的 Skill](../.agents/skills/align-workflow/SKILL.md)，再按下表进入所需资料。本目录是项目的唯一管理入口：`nodes.yaml` 是工作状态的主账，`project/` 仅保留 4 份正式总纲文档，`modules/` 保留模块契约，其余目录是登记资料与 Host 写回的数据。

当前 Agent 以 **文件方式** 维护工作数据；桌面 Host 也读写同一份 `.work/`。项目整体架构、技术栈、代码目录与分批路线图统一维护在 [产品与技术架构总纲](project/architecture.md)，具体工作状态只看 `nodes.yaml`。历史审计与已废弃候选方案只保留在作者本机，不随仓库发布。

## 1、资料目录

```text
.agents/skills/align-workflow/
  SKILL.md                     怎样使用 Align 组织工作
  references/                  文件约定与开发方法
  scripts/validate_project.py  项目关系与引用校验
.work/
  project.yaml                 项目身份与文件入口
  definition.yaml              类型、状态、关系、上下文种类、视图与表格列
  nodes.yaml                   项目、频道与全部工作记录（状态主账）
  context.yaml                 登记资料与集合的入口
  agents.yaml                  Agent Profile 与总管/频道配置
  pins.yaml                    频道置顶资料/应用/外链记录
  people.yaml                  可选的本地人员定义
  mcp.yaml                     可选的项目 stdio/HTTP MCP 登记；只保存环境变量名引用
  project/
    product.md                 最终产品形态、核心定位与六项基础能力
    architecture.md            产品架构、三层 Agent 分层、技术架构、锁定技术栈、代码目录与 Batch 1–4 路线图
    interaction.md             无 TabBar 单舞台、三段扁平侧栏、#频道工作台、图谱与沙盒交互规范
    onboarding.md              首次使用与老项目搭建流程（候选设计）
    method.md                  项目构成、拆解方法、配置参数与技能改进（候选设计）
    kernel-audit.md            内核与 Multica 对照审查及修复顺序
    development.md             开发流程与验收规则
  modules/
    work.md                    事情与资料
    runtime.md                 Agent 接入（Multica daemon）
    coordination.md            协作、编排与监督
    workspace.md               代码工作区、交付与预览宿主
    ui.md                      工作台前端
    platform.md                本地平台与 Electron 桌面壳
    site.md                    官网
    skills.md                  内置技能：调研、审计与目标技能集
  notes/  assets/  space.json  canvas/   笔记、图片、项目画布、原型（Host 与界面写入）
  feedback/                    历史反馈原文与原图（本机运行数据，不随仓库发布）
  versions/  results/  conversations/  conclusions.yaml  annotations.yaml  decisions/  understanding/
                               内容版本、会话结果、问题会话、结论候选、批注、决定、理解（Host 写入）
  examples/                    可操作的验收示例（页面预览、开发预览、原型、版本批注）
  backlog.md                   工作池只读入口
```

## 2、从哪里读

| 现在要做什么 | 入口 |
| --- | --- |
| 一眼看清最终产品架构、技术栈、代码目录与开发计划 | [产品与技术架构总纲](project/architecture.md) |
| 了解产品定位、核心对象与使用过程 | [产品设计](project/product.md) |
| 看最终界面长什么样、三段侧栏与交互规则 | [交互设计](project/interaction.md) |
| 首次使用、老项目搭建工作空间的流程 | [首次使用与项目搭建](project/onboarding.md) |
| 项目怎么分频道、怎么拆任务、继承哪些材料、有哪些参数 | [项目构成与拆解方法](project/method.md) |
| 内置技能怎么设计、覆盖哪些职责、有哪些缺口 | [内置技能](modules/skills.md) |
| 内核哪些用了 Multica、哪些自写，要修什么 | [内核与 Multica 对照审查](project/kernel-audit.md) |
| 产品链路为什么总出问题、怎么系统性地收口 | [产品链路系统审查](project/flow-audit.md) |
| 开始设计、实现、审查或交付一件工作 | [开发流程](project/development.md) |
| 调整节点类型、状态、视图与表格列 | [项目定义](definition.yaml)、[节点主账](nodes.yaml) |
| 查某份设计或源码归谁维护 | [上下文索引](context.yaml) |

模块契约：[事情与资料](modules/work.md)、[Agent 接入](modules/runtime.md)、[协作与监督](modules/coordination.md)、[代码工作区与交付](modules/workspace.md)、[工作台](modules/ui.md)、[本地平台](modules/platform.md)、[官网](modules/site.md)。

## 3、维护规则

- 状态只写 `nodes.yaml`；设计文档写清晰终态与契约，严格区分**已落地现状**与**待开发计划**。
- `.work/project/` 固定保留上述 4 份 owner 文档；更新既有 owner 文档，不新增编号替代版或过程性垃圾草稿。
- 本机 `.archive/` 只作历史参考，不随仓库发布，也不作为当前设计与状态依据。

## 4、校验

```sh
python3 .agents/skills/align-workflow/scripts/validate_project.py .
pnpm check:docs
pnpm verify
```

历史归档保留在作者本机，不随仓库发布。
