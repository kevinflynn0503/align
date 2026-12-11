# 项目文件约定

这是本 Skill 的文件工作方式，版本为 1。当前 Align Host 已接通登记资料读写，以及 `.work/`
的节点、任务、需求和缺陷 CRUD；类型、状态、负责人、表格列和自定义属性可写回项目文件。Host 已将 `.work` 任务、Agent、共同理解和决定接入执行引擎；运行状态保存在仓库外。真实 CLI 的派发、权限回应、恢复和结果验收仍需逐项实测。内置 UI 组件库已接入，任意 HTML 和外部组件场景仍待完成。`mode: files`
是 Agent 的操作方式，不表示界面只读；不能只改为 `host` 就宣布完整工作流可用。

## 入口

```text
.work/
  README.md          人和 Agent 的阅读入口
  project.yaml       项目身份、工作方式与以下文件的位置
  definition.yaml    本项目的类型、状态、上下文种类与视图定义
  nodes.yaml         节点与关系
  context.yaml       正式资料、源码、预览与成果的引用
  agents.yaml               Agent 配置（首次保存时创建）
  people.yaml               本地人员档案（不代表登录账号或在线状态）
  understanding/            Host 维护的当前理解
  decisions/                已记录的节点决定
  canvas/                   登记的自由画布资料
  project/           项目级设计，按需要分文件
  modules/           模块级设计，按维护责任分文件
  feedback/          反馈集合、附件与生成的卡片视图
```

文件名作为默认约定，`project.yaml` 中的索引路径均相对 `.work/`。上下文的 `path`
相对仓库根目录；不得把临时运行数据写入这些文件。

```yaml
format: align-workflow/v1
id: example
title: 示例项目
mode: files
root_node: example
definition: definition.yaml
nodes: nodes.yaml
context: context.yaml
```

## 定义

`definition.yaml` 包含 `types`、`context_kinds`、`context_states` 和 `views`。

- 每种节点类型声明 `label`、`role`、`states`、`children`。`role` 使用
  `project / scope / work / task`，表达项目、长期范围、具体工作和执行单元；这些角色不规定固定四层树。
- `children` 列出允许直接包含的类型；关联到多个模块用 `affects`，等待另一项工作用 `depends_on`。
- `context_kinds` 由项目选择，如
  `document / diagram / prototype / component / page / verification / external`。
- `context_states` 区分 `draft / adopted / reference`
  等资料状态。实现、验证和发布事实保留在相应结果中。
- 每个视图给出 `label`、`purpose` 和
  `source`（`nodes / context / runtime`），表达需要怎样看这些对象。可补角色筛选或关系选择；视图定义不等于界面已经实现。

## 节点

`nodes.yaml` 为含 `nodes` 数组的对象。每项包含 `id / type / title / state`，项目根以外还需
`parent`。

可选内容：`owner`、`goal`、`acceptance`、`affects`、`depends_on`、`inputs`、`outputs`。`affects`、`depends_on`
引用节点 ID；`inputs`、`outputs` 引用上下文 ID。ID 稳定，改名或改归属时不重新创建节点。

执行指派统一写 `assignment: { kind: agent | person, id: ... }`，或 `null` 表示未指派。
对应身份来自 `agents.yaml`、`people.yaml`。项目的智能体共同组成项目小队，总负责沿用`project.yaml.coordinatorId`，不新增独立小队实体。
`owner` 可保留为记录的文字维护者，不用于派发；上下文条目的 `owner` 仍引用维护节点。旧 `node.agent` 兼容读取，明确保存负责人时使用canonical assignment。
旧 `assignment.kind=squad` 和 `.work/squads.yaml` 为只读历史：不删除或自动重写文件，不在普通标题/状态修改时更换负责人；若旧队长不可用，明确拒绝执行，不转派给其他智能体。旧Run作用域保留历史，不继续创建新队伍执行。人员档案不可启动CLI。

完成记录可放在节点 `result`：`summary` 说明结果，`checks` 列出检查名称与状态；状态变化记录
`updated_at`。完整运行日志留在仓库外，不能用结果摘要替代必要验证。

文件方式由总负责人协调公共索引的编辑；界面与文件工具维护同一来源，写入前读最新状态、写入后回读。节点的
`state` 表示工作状态；CLI 进程状态、工具事件、端口、原始聊天在仓库外，不与它混写。

## 上下文与集合

`context.yaml` 的 `items` 登记长文档、源码或外部资料，每项包含 `id / title / owner / kind / state`
和实际存在的 `path` 或 `url`。`owner`
引用维护节点。正文写实际设计，维护者、状态和更新时间由属性保存。

反复出现的结构化记录使用集合，不强制每条一份文件。`collections` 登记集合的
`id / kind / owner / path`；节点的 `inputs / outputs` 可直接引用集合内稳定且全局唯一的记录 ID。

```yaml
collections:
  - id: feedback
    kind: feedback
    owner: align
    path: .work/feedback/index.json
```

资料可以引用 `.work/` 设计或正常源码目录；组件源码不复制进管理目录。预览条目的 `preview.status` 使用
`unconfigured / available / unavailable`，不得把没有运行的预览写成可用。内置组件库使用
`preview.kind: builtin`、`preview.name: ui-primitives`，复用当前产品组件；它不表示任意源码都能执行。条目设置
`navigation: false`
时仍可引用，但不进入日常侧栏。执行与验收输入要记录具体版本；临时端口和进程留在运行目录。

## 反馈集合

`.work/feedback/index.json` 使用 `schema: align-feedback/v1`，包含三组数据：

- `sources`：原始来源。消息保存完整原文、来源定位及 SHA-256；截图来源引用原图附件。
- `assets`：附件索引。每项有稳定 `id`、仓库相对 `path`、`mime_type`、`sha256`
  和原始文件名；原图保存在 `assets/`。
- `items`：反馈记录。每项有
  `id / title / owner / kind / state / source_id / content / metadata`。`kind` 为
  `feedback`，来源记录的 `state` 为 `reference`。

`content` 是有序内容块：文字块使用 `type: text` 和 `text`，可记录原图中可辨认的
`speaker`；图片块使用 `type: image` 和
`asset_id`。一条记录可以同时有文字和多张图。图片 ID 必须属于该来源，不能只存在于总附件表里却关联错记录。

消息来源使用 `kind: message`，`text` 保留完整原文，`sha256` 对应原始 UTF-8 字节；其图片列在
`attachment_ids`。图片来源使用 `kind: image` 和 `asset_id`。`origin`
保存出处、会话与行号、可见发言人等溯源信息；未知日期不猜测。

`metadata.triage.status` 使用
`unreviewed / reviewed / needs_clarification`；`metadata.triage.applicability` 使用
`unknown / current / resolved / not_applicable`。简短 AI 整理放
`metadata.analysis`，长篇分析另成设计或研究成果。关联工作从节点 inputs 反查，不复制关系。

卡片是记录的展示方式。当前产品直接读取集合，在右侧显示原文与注册原图，属性按需展开。`scripts/render_feedback.py <项目根>`
可额外生成离线只读
`index.html`；它是导出视图，不是产品的数据入口，不独立维护，也不为每张卡再创建 Markdown 文件。

## 历史与当前

`.archive/`
中的文件仅作参考。归档内不修正文案、更新索引或重新启用历史规则；重新采纳的内容在当前资料里维护并保留出处。用户明确要求保留的项目反馈按上面的来源与附件组织，不搬整个聊天缓存。

设计采纳、工作完成、验证和发布各自有依据。来源核对属性不等于工作完成状态；旧意见不自动成为当前要求或仍未修复的缺陷。
