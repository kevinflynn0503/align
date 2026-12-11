# 导入 DSH 插件

Align 可以把本地的 DeepSeek Harness（DSH）插件目录导入成个人应用。

## 导入

1. 打开应用页。
2. 点**导入 DSH 插件**。
3. 填本地插件目录的路径，确认。
4. 导入后它出现在个人应用列表里，可以像别的个人应用一样固定到频道。

## 目录里要有什么

目录至少要有 `package.json` 或 `align-app.json` 其中一个。

Align 按这个顺序找入口：

1. `align-app.json` 里的 `entry`
2. HTML：`index.html`、`dist/index.html`、`client/index.html`、`public/index.html`
3. JS：`package.json` 的 `browser`、`dist/client.js`、`client/index.js`、`index.js`、`package.json` 的 `main`

都找不到时，生成一张只有标题和说明的占位应用，你可以之后在对话里继续做。

## 限制

::: warning 只支持单入口的客户端插件
导入的插件在沙盒里运行，用 `window.alignApp` 和 Align 通信。
:::

- 只支持单个入口的**客户端**插件。
- 后端钩子不会执行。如果入口 JS 引用了 `cordis`、`@deepseek-harness/`、`node:`、`electron`、`fs`、`child_process`，导入会给出警告。
- 没有声明权限时，默认只给 `storage` 和 `read-work`。
- 默认出现位置是频道固定标签和侧栏。

要改权限或位置，在应用目录的 `align-app.json` 里写，见[开发插件](/plugins)。
