# Personal apps

A personal app is a small tool you want, such as a schedule board or a monitoring panel. It is a small web page that runs in a sandbox, saved in `~/.align/apps/<id>/`, and usable across projects.

## Create in chat

1. Say what you need in chat, for example "build a board of this channel's tasks". Or write it in the Creator input on the Apps page.
2. The coordinator works in the order `app_inspect`, `app_save`, `app_pin`: read the sandbox contract, let the Host write the app, pin it to a channel.
3. The preview shows live on the left of the Apps page.

All writes go through the Host. An agent's workspace cannot write to `~/.align/apps/` directly.

## Pin to a channel

Once pinned, the app becomes a tab of that channel and fills the content area.

- Ask the coordinator in chat, or choose "Pin to project #channel" on the Apps page.
- Pins are recorded in `.work/pins.yaml` and `~/.align/app-bindings.yaml`.

## 200 ms hot reload

After you edit the app's source, or an agent does, the preview refreshes in about 200 ms. No restart.

## Reference in chat

Type `@app:<id>` to put a clickable link to the app in chat and in task bodies.

## Manifest panel

The manifest panel on the right of the Apps page shows:

- Permissions
- Where it appears
- Channels it is pinned to
- Declared tools

::: warning Current limit
Declared tools are declarations only. Agents cannot call them yet.
:::

## Write one yourself

The manifest format, the `window.alignApp` API and the limits are in [Building apps and plugins](/en/plugins).
