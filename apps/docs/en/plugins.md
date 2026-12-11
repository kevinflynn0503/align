# Building apps and plugins

A personal app and an imported DSH plugin are the same thing: a directory with a manifest, `align-app.json`, and a web entry. It runs in a sandbox and talks to Align through `window.alignApp`.

In most cases you do not need to write one by hand. Ask the coordinator in chat; see [Personal apps](/en/guides/personal-apps). This page is for people who want to write their own.

## Directory layout

```text
~/.align/apps/<id>/
├── align-app.json   manifest
├── index.html       entry (default)
└── storage.json     the app's own storage, managed by the Host
```

Save any file and the preview refreshes in about 200 ms.

## The manifest

```json
{
  "id": "task-peek",
  "title": "Task peek",
  "subtitle": "See the tasks of this channel",
  "version": "1.0.0",
  "entry": "index.html",
  "slots": ["channel-pinned-tab"],
  "permissions": ["read-work", "storage"]
}
```

| Field | Notes |
| --- | --- |
| `id` | Lowercase letters, digits, `-`, `_`. Other characters become `-`. Defaults to the directory name |
| `title` | Display name. Defaults to `id` |
| `subtitle` | One-line description, optional |
| `version` | Defaults to `1.0.0` |
| `entry` | Entry file name; only the file name part is used. Defaults to `index.html` |
| `slots` | Where it appears; see below. Defaults to `["channel-pinned-tab"]` |
| `permissions` | See below. Defaults to empty, which means the app can do nothing |
| `tools` | Declared tools; each has `name`, `description` and an optional `parametersSchema` |
| `enabled` | Set to `false` to disable |

Unknown slots and permissions are dropped.

## Slots

| Slot | Where it appears |
| --- | --- |
| `channel-pinned-tab` | A tab on the channel's top bar |
| `channel-inspector` | The channel's side inspector |
| `sidebar-personal-app` | Personal apps in the left sidebar |
| `global-page` | A global page |

## Permissions

Every API call is permission-checked. Without permission it returns `PERMISSION_DENIED`.

| Permission | Allows |
| --- | --- |
| `read-work` | Read work |
| `write-work` | Create tasks |
| `storage` | Read and write the app's storage |
| `network` | Make http/https requests |

`getContext` needs no permission.

## window.alignApp

It is predefined in the sandbox. You do not import it.

| Method | Permission | Notes |
| --- | --- | --- |
| `getContext()` | none | Returns `appId`, `title`, `channelId`, `projectId`, `theme`, `permissions` |
| `readWork(query)` / `listTasks(channelId)` | `read-work` | Read tasks, scoped to the current project and channel |
| `createTask(title)` / `work.createTask(input)` | `write-work` | Create a task in the current channel. `input` may have `title`, `body`, `channelId` |
| `getStorage(key)` | `storage` | Read a value; returns `null` when missing |
| `setStorage(key, value)` | `storage` | Write a value, saved to `storage.json` |
| `fetch(url, init)` | `network` | Only `http://` or `https://`. `init` may have `method`, `headers`, `body` |
| `onContextChange(fn)` | none | Called when the theme or channel changes; returns an unsubscribe function |

Every method returns a Promise. On failure the Promise rejects with an error that has a `code`:

| code | Meaning |
| --- | --- |
| `PERMISSION_DENIED` | Missing permission. The error carries `requiredPermission` |
| `INVALID_REQUEST` | Bad arguments |
| `APP_NOT_FOUND`, `APP_DISABLED` | The app does not exist or is disabled |
| `HANDLER_ERROR` | Not available here, for example no project is open |

## Theme tokens

The sandbox page comes with these CSS variables, and they switch with Align's light and dark themes (`<html data-theme="light|dark">`):

| Variable | Use |
| --- | --- |
| `--align-bg` | Page background |
| `--align-surface` | Card and input surface |
| `--align-fg` | Body text |
| `--align-muted` | Secondary text |
| `--align-border` | Borders |
| `--align-accent` | Accent color |
| `--align-accent-tint` | Light tint of the accent |
| `--row` | The one row height, 32px |

The default font is Lexend at 13px.

## Minimal example

`index.html`:

```html
<!doctype html>
<html>
<body style="padding:16px">
  <h3>Task peek</h3>
  <ul id="list"></ul>
  <form id="f" style="display:flex;gap:8px;margin-top:12px">
    <input id="t" placeholder="New task title"
      style="flex:1;height:var(--row);padding:0 10px;border:1px solid var(--align-border);
             border-radius:6px;background:var(--align-surface);color:var(--align-fg)" />
    <button style="height:var(--row);padding:0 12px;border:1px solid var(--align-border);
                   border-radius:6px;background:var(--align-accent-tint);color:var(--align-fg)">
      Create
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

`align-app.json`:

```json
{
  "id": "task-peek",
  "title": "Task peek",
  "slots": ["channel-pinned-tab"],
  "permissions": ["read-work", "write-work"]
}
```

Put them in `~/.align/apps/task-peek/` and pin the app to a channel from the Apps page.

## Limits

- The app runs in an iframe with `sandbox="allow-scripts"` and reaches Align only through `window.alignApp`. There is no Node and no file system.
- Every call is executed by the Host under the manifest's permissions.
- App source and `storage.json` live in `~/.align/apps/`, not in the project repository.
- `tools` are declarations only. Agents cannot call them yet.
- Imported DSH plugins support single-entry client-side plugins only; see [Import DSH plugins](/en/guides/dsh-import).
