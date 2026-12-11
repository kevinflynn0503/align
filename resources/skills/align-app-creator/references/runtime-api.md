# Runtime capabilities

Every call is checked by the Host against the manifest's permissions; a missing permission is refused. The contract returned by `app_inspect` is authoritative; what follows is a writing-time cheat sheet.

## Save parameters

- `slots`: `channel-pinned-tab`, `channel-inspector`, `sidebar-personal-app`, `global-page`. Unknown values are rejected.
- `permissions`: `read-work`, `write-work`, `storage`, `network`. Request only what is used.
- `tools`: declared tools. Currently descriptive only; agents cannot call them, so do not promise that capability to the person.

## `window.alignApp`

| Interface | Permission | Effect |
| --- | --- | --- |
| `getContext()` | none | App id, current channel, theme and granted permissions |
| `readWork({ channelId?, status? })` | `read-work` | Read the current channel's tasks (including child nodes) |
| `createTask(title or { title, body?, channelId? })` | `write-work` | Create a task in the current channel; returns `taskId` |
| `getStorage(key)` / `setStorage(key, value)` | `storage` | Private app storage that survives restarts |
| `fetch(url, init?)` | `network` | The Host makes the http(s) request on the app's behalf |

## Common mistakes

- Using `localStorage` as persistence without the `storage` permission: the sandbox does not guarantee it is kept; use `setStorage`.
- Requesting `write-work` while only reading data.
- Assuming the network is there; when `network` fails the page must show an error, not a blank screen.
