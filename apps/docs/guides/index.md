# 使用指南

按一次完整的工作流排列。

```mermaid
flowchart LR
  A[工作树] --> B[总负责对话]
  B --> C[派发]
  C --> D[评审与合并]
  A --> E[上下文与批注]
  E --> B
```

| 页面 | 做什么 |
| --- | --- |
| [工作树](/guides/work-tree) | 创建、编辑、整理工作 |
| [总负责对话与提议](/guides/coordinator) | 把目标变成可确认的工作 |
| [派发与工作树隔离](/guides/dispatch) | 让 Agent 开始干活 |
| [评审与合并](/guides/review-merge) | 看 diff，合并或打回 |
| [上下文与批注](/guides/context) | 登记文档，选中文字做批注 |
| [笔记与记忆](/guides/notes-memories) | 随手记和跨项目经验 |
| [个人应用](/guides/personal-apps) | 在对话里做自己的小工具 |
| [导入 DSH 插件](/guides/dsh-import) | 导入 DeepSeek Harness 插件 |
| [UI 组件库预览](/guides/ui-library) | 查看界面令牌和组件 |
