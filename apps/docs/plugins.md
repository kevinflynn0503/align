# 开发插件

个人应用和导入的 DSH 插件是同一种东西：一个目录，里面有清单 `align-app.json` 和一个网页入口，运行在沙盒里，通过 `window.alignApp` 和 Align 通信。

大多数情况下你不需要手写，让总负责在对话里生成就行，见[个人应用](/guides/personal-apps)。这一页给想自己写的人。

## 目录结构

```text
~/.align/apps/<id>/
├── align-app.json   清单
├── index.html       入口（默认）
└── storage.json     应用自己的存储，由 Host 管理
```

保存任何文件，约 200 毫秒后预览刷新。

## 清单 align-app.json

```json
{
  "id": "task-peek",
  "title": "任务速览",
  "subtitle": "看当前频道的任务",
  "version": "1.0.0",
  "entry": "index.html",
  "slots": ["channel-pinned-tab"],
  "permissions": ["read-work", "storage"]
}
```

| 字段 | 说明 |
| --- | --- |
| `id` | 小写字母、数字、`-`、`_`。其他字符会被换成 `-`。缺省用目录名 |
| `title` | 显示名。缺省用 `id` |
| `subtitle` | 一句话说明，可选 |
| `version` | 缺省 `1.0.0` |
| `entry` | 入口文件名，只取文件名部分。缺省 `index.html` |
| `slots` | 出现的位置，见下。缺省 `["channel-pinned-tab"]` |
| `permissions` | 权限，见下。缺省为空，什么都不能做 |
| `tools` | 声明的工具，每项有 `name`、`description`、可选的 `parametersSchema` |
| `enabled` | 设为 `false` 停用 |

无法识别的 slot 和权限会被丢掉。

## 位置（slots）

| slot | 出现在哪 |
| --- | --- |
| `channel-pinned-tab` | 频道顶栏的一个标签页 |
| `channel-inspector` | 频道的侧边检视区 |
| `sidebar-personal-app` | 左侧栏的个人应用 |
| `global-page` | 全局页面 |

## 权限

每个接口调用都经过权限检查。没有权限时返回 `PERMISSION_DENIED`。

| 权限 | 允许 |
| --- | --- |
| `read-work` | 读取工作 |
| `write-work` | 创建任务 |
| `storage` | 读写应用存储 |
| `network` | 发起 http/https 请求 |

`getContext` 不需要权限。

## window.alignApp

沙盒里已经定义好，不需要引入。

| 方法 | 权限 | 说明 |
| --- | --- | --- |
| `getContext()` | 无 | 返回 `appId`、`title`、`channelId`、`projectId`、`theme`、`permissions` |
| `readWork(query)` / `listTasks(channelId)` | `read-work` | 读取任务。落到当前项目和频道 |
| `createTask(title)` / `work.createTask(input)` | `write-work` | 在当前频道新建任务。`input` 可带 `title`、`body`、`channelId` |
| `getStorage(key)` | `storage` | 读一个值，没有时返回 `null` |
| `setStorage(key, value)` | `storage` | 写一个值，落盘到 `storage.json` |
| `fetch(url, init)` | `network` | 只允许 `http://` 或 `https://`。`init` 可带 `method`、`headers`、`body` |
| `onContextChange(fn)` | 无 | 主题或频道变化时回调，返回取消函数 |

所有方法返回 Promise。出错时 Promise 被拒绝，错误对象带 `code`：

| code | 含义 |
| --- | --- |
| `PERMISSION_DENIED` | 缺权限。错误里有 `requiredPermission` |
| `INVALID_REQUEST` | 参数不对 |
| `APP_NOT_FOUND`、`APP_DISABLED` | 应用不存在或已停用 |
| `HANDLER_ERROR` | 当前环境不可用，比如没有打开项目 |

## 主题令牌

沙盒页面会预置这些 CSS 变量，并随 Align 的浅色和深色主题切换（`<html data-theme="light|dark">`）：

| 变量 | 用途 |
| --- | --- |
| `--align-bg` | 页面背景 |
| `--align-surface` | 卡片、输入框表面 |
| `--align-fg` | 正文文字 |
| `--align-muted` | 次要文字 |
| `--align-border` | 边框 |
| `--align-accent` | 强调色 |
| `--align-accent-tint` | 强调色的浅底 |
| `--row` | 统一行高 32px |

默认字体是 Lexend，字号 13px。

## 最小示例

`index.html`：

```html
<!doctype html>
<html>
<body style="padding:16px">
  <h3>任务速览</h3>
  <ul id="list"></ul>
  <form id="f" style="display:flex;gap:8px;margin-top:12px">
    <input id="t" placeholder="新任务标题"
      style="flex:1;height:var(--row);padding:0 10px;border:1px solid var(--align-border);
             border-radius:6px;background:var(--align-surface);color:var(--align-fg)" />
    <button style="height:var(--row);padding:0 12px;border:1px solid var(--align-border);
                   border-radius:6px;background:var(--align-accent-tint);color:var(--align-fg)">
      创建
    </button>
  </form>
  <script>
    async function load() {
      const tasks = await window.alignApp.readWork({});
      list.replaceChildren(...tasks.map(t => Object.assign(document.createElement("li"), { textContent: t.title })));
    }
    f.onsubmit = async (e) => {
      e.preventDefault();
      await window.alignApp.createTask(t.value);
      t.value = "";
      load();
    };
    load();
  </script>
</body>
</html>
```

`align-app.json`：

```json
{
  "id": "task-peek",
  "title": "任务速览",
  "slots": ["channel-pinned-tab"],
  "permissions": ["read-work", "write-work"]
}
```

放进 `~/.align/apps/task-peek/`，在应用页固定到一个频道即可。

## 限制

- 应用运行在 `sandbox="allow-scripts"` 的 iframe 里，只能通过 `window.alignApp` 访问 Align。没有 Node、没有文件系统。
- 每个调用都由 Host 按清单权限执行。
- 应用源码和 `storage.json` 在 `~/.align/apps/`，不在项目仓库里。
- `tools` 目前只是声明，Agent 还不能调用。
- 导入的 DSH 插件只支持单入口的客户端插件，见[导入 DSH 插件](/guides/dsh-import)。
