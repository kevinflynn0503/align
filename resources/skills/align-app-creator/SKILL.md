---
name: align-app-creator
description: "Use when the person wants a small tool, dashboard or visualisation page for their own use, pinned to a channel in Align: read the sandbox contract with app_inspect, save a single-file HTML app with app_save, pin it to channels with app_pin. To change an existing app, read it with app_get first. Not for product pages that belong in the repository."
---

# align-app-creator

A personal app is the user's own small tool: single-file HTML that runs in Align's sandbox, stored under `~/.align/apps/<id>/`, usable across projects, and pinnable to channel top bars of the current project. You cannot write that directory yourself; every write goes through a Host command. A file written in the workspace does not become an app. Write to the person in the project's language, and write the app's own interface text in that language too (see `align-core`).

## When not to do it

- The person wants a product page or feature in the repository: that is an ordinary task, not a personal app.
- The data to connect to is outside what app permissions allow: say what cannot be done and promise nothing.
- Write commands (`app_save`, `app_pin`, `app_unpin`, `app_remove`) need coordinator permission. Without it you can only read; tell the person the coordinator has to save it.

## Procedure

- [ ] 1. **Pin down the purpose**: confirm in one sentence what it solves, who uses it and which data it reads or writes. If that is already clear, do not ask again.
- [ ] 2. **Read the contract**: `app_inspect`. Use only the slots and `window.alignApp` interfaces it lists.
- [ ] 3. **See what exists**: `app_list`; to change an app, `app_get` first to read the manifest and source, and build on it.
- [ ] 4. **Write the page**: single-file HTML, at most 512KB, following `references/design-rules.md`.
- [ ] 5. **Save**: `app_save`. For a new app omit `id`; to update, pass the original `id`, and for a description-only change `sourceCode` may be omitted. Request only the permissions the app uses (see `references/runtime-api.md`).
- [ ] 6. **Pin**: `app_pin` (the channel id must be an existing node of this project). `app_unpin` when it is no longer needed.
- [ ] 7. **Tell the person**: the app name, which channels it is pinned to and how to use it. You may write `@app:<appId>` so they can open it.

Use `app_remove` only when the person explicitly asks to delete.

## Check

After saving confirm: the result lists no rejected fields; the app is clear in both light and dark themes; no extra permissions were requested; no external scripts or secrets are in the source.

## References

- `references/runtime-api.md`: slots, permissions and the `window.alignApp` interface.
- `references/design-rules.md`: visual and layout rules inside the sandbox.
