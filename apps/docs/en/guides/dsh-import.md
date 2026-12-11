# Import DSH plugins

Align can import a local DeepSeek Harness (DSH) plugin directory as a personal app.

## Import

1. Open the Apps page.
2. Click **Import DSH plugin**.
3. Enter the path of the local plugin directory and confirm.
4. After import it appears in the personal apps list and can be pinned to a channel like any other.

## What the directory needs

It needs at least one of `package.json` or `align-app.json`.

Align looks for the entry in this order:

1. `entry` in `align-app.json`
2. HTML: `index.html`, `dist/index.html`, `client/index.html`, `public/index.html`
3. JS: `browser` in `package.json`, `dist/client.js`, `client/index.js`, `index.js`, `main` in `package.json`

If none is found, Align creates a placeholder app with only a title and description, which you can continue building in chat.

## Limits

::: warning Single-entry client-side plugins only
An imported plugin runs in the sandbox and talks to Align through `window.alignApp`.
:::

- Only single-entry **client-side** plugins are supported.
- Backend hooks do not run. If the entry JS references `cordis`, `@deepseek-harness/`, `node:`, `electron`, `fs` or `child_process`, the import shows a warning.
- With no declared permissions, only `storage` and `read-work` are granted.
- By default it appears as a channel pinned tab and in the sidebar.

To change permissions or placement, write them in the app directory's `align-app.json`; see [Building apps and plugins](/en/plugins).
