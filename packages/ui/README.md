# @align/ui

产品唯一的 React UI。浏览器开发入口和 Electron 入口复用同一份源码。

- [交互设计](../../.work/project/interaction.md)
- [UI 模块设计](../../.work/modules/ui.md)
- [项目规则](../../AGENTS.md)

`screens/`、`drawer/`、`components/` 经 `store.tsx` 使用数据与操作；Host 契约来自 `@align/contracts`。共同样式在 `src/styles.css`，基础控件在 `src/components/primitives.tsx`。

```sh
pnpm --filter @align/ui dev
pnpm --filter @align/ui test
```

开发入口使用 MockHost。启动地址以 Vite 输出为准；`?empty` 查看空项目，`?stress` 查看大量内容，`?tick=300` 调整模拟执行间隔。

七条工作台主路径测试使用 `MockHost({ tickMs: 0 })`；组件规范、文案、样式和测试要求以根 `AGENTS.md` 为准。登记上下文和原生反馈图片已接通；HTML 与真实组件场景仍按设计逐项实现，源码展示明确标明未配置预览。
