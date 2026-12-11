# resources

`templates/work-default/` 与 `templates/research/` 是当前正式模板，每份包含 `definition.yaml` 和 `template.json`。Host 在创建 `.work` 前提供预览，默认使用研发模板，研究模板不创建反馈集合。目录整体随桌面装配；已存在项目默认沿用原定义，显式不匹配的模板被拒绝。

首批支持定义驱动的表格、工作视图与导航；多类型表、高级字段、额外 renderer、迁移和升级未实现。已实例化项目自己的 `.work` 保持权威。

本仓库使用的本地 Skill 是 [align-workflow](../.agents/skills/align-workflow/SKILL.md)，工作资料放在 `.work/`。新工作不自动继承这里的节点类型、产物路径或执行规则。

旧 `dev/design/experiment` 模板、其 schema 和校验器从未被 Host 加载，已移出仓库，不作为现行模板规范。
`skills/` 中的历史候选资源不自动成为项目开发指令；其中旧路径约定不恢复 `.align` 兼容。
当前架构定位、Skill 收口与后续计划见 [产品与技术架构总纲](../.work/project/architecture.md)。
