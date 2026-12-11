# DeepSeek Harness (`third_party/dsh`) — Provenance & Derivation Record

## Upstream Source

- **Repository**: `https://github.com/deepseek-ai/deepseek-harness.git`
- **Pinned Revision**: `da0d9842537f4ce472691d53ad9467eaa5a0b0a8`
- **License**: MIT (`Copyright (c) 2026 DeepSeek`, preserved in [`da0d9842537f4ce472691d53ad9467eaa5a0b0a8/LICENSE`](./da0d9842537f4ce472691d53ad9467eaa5a0b0a8/LICENSE))
- **Checksums & File Manifest**: [`da0d9842537f4ce472691d53ad9467eaa5a0b0a8/ORIGIN.json`](./da0d9842537f4ce472691d53ad9467eaa5a0b0a8/ORIGIN.json)

## Retained Subtrees

Only the plugin microkernel, HMR watcher, runtime API catalog, UI slot ledger, and iframe sandbox subsystems are staged under `da0d9842537f4ce472691d53ad9467eaa5a0b0a8/`:

| Upstream Path | Purpose in Reference Snapshot |
| --- | --- |
| `vendor/cordis` | Fiber-scoped dependency injection (`provide` / `inject`), LIFO `effect` disposal, and reversible plugin unloading |
| `vendor/hmr` | Debounced file watcher and atomic plugin reload / rollback model |
| `vendor/schemastery` | Declarative configuration schema reference |
| `packages/extensions/cordis-host-runner` | Host-side dynamic plugin lifecycle, permission guard, and API catalog structure |
| `packages/extensions/cordis-client-runner` | Browser-side plugin evaluator and slot catalog contract |
| `packages/extensions/tool-cordis` | Read-only runtime API discovery catalog (`cordis_inspect` pattern) |
| `packages/client/script-realm-iframe` | Isolated browser `<iframe sandbox>` execution realm and teardown lifecycle |
| `packages/client/ui-slots` | Reactive UI slot ledger (`subscribe` / `getVersion` / `entriesOf`) for React `useSyncExternalStore` |

No upstream agent loop, provider session transcript, or global CLI configuration logic is imported or executed.

## Record of Changes & Derivation in `@align/plugin-kernel`

`@align/plugin-kernel` (`packages/plugin-kernel/`) is a clean TypeScript adaptation derived from the retained MIT subsystems above, tailored to Align's Personal Apps & Sandbox architecture while naming all product-facing surfaces **Align**:

1. **Cordis-Style Reversible Plugin Microkernel (`packages/plugin-kernel/src/kernel.ts`)**
   - Derived from `vendor/cordis/src/{context.ts,fiber.ts,registry.ts}` and `packages/client/ui-slots/src/client/renderer.ts`.
   - Implements `AlignPluginKernel` in pure isomorphic TypeScript (zero `node:*` imports) with fiber-scoped `provide`, `inject`, `effect` (LIFO cleanup), `slot` (`PersonalAppSlot` registration + monotonic version store), `tool` (`PluginToolDescriptor` registration), `registerPlugin`, and `dispose`.
   - Unloading a plugin disposes every service, UI slot entry, tool descriptor, and side-effect registered within its scope in reverse order.

2. **Runtime API Catalog (`buildRuntimeApiCatalog` in `packages/plugin-kernel/src/kernel.ts`)**
   - Derived from `packages/extensions/tool-cordis/src/index.ts` and `packages/extensions/cordis-{host,client}-runner/src/*api-catalog.ts`.
   - Exposes `PluginRuntimeApiCatalog` describing the `window.alignApp` guest SDK `.d.ts` contract, `align-app.json` manifest schema, supported `PersonalAppSlot`s (`channel-pinned-tab`, `channel-inspector`, `sidebar-personal-app`, `global-page`), and allowed host bridge methods so Creator Mode CLI agents can author Personal Apps accurately on the first attempt.

3. **Host Personal App Manager & 200ms HMR (`packages/plugin-kernel/src/host.ts`)**
   - Derived from `vendor/hmr/src/index.ts` and `packages/extensions/cordis-host-runner/src/{guard.ts,lifecycle.ts}`.
   - Persists user-owned Personal Apps globally under `<stateDir>/apps/<appId>/` (`align-app.json`, `index.html` or `app.tsx`, and private `storage.json`) with `align-app://<appId>/<entry>` URLs.
   - Persists `#频道` & project tags separately in `<stateDir>/app-bindings.yaml` (`AppChannelBinding[]`) and global memories in `<stateDir>/memories.yaml` (`GlobalMemoryItem[]`).
   - Runs a 200ms debounced `fs.watch` HMR loop over `<stateDir>/apps` that reloads modified manifests/sources into the `AlignPluginKernel` registry and notifies `onChanged("personalApps")`.
   - Enforces `PersonalAppPermission` (`read-work`, `write-work`, `storage`, `network`) in `handleSandboxMessage(appId, payload)` and exposes active `PluginToolDescriptor[]` via `activePluginTools()`.

4. **Isolated Browser Sandbox & Slot Renderer (`packages/plugin-kernel/src/client.tsx`)**
   - Derived from `packages/client/script-realm-iframe/src/client/iframe.ts` and `packages/client/ui-slots/src/client/renderer.ts`.
   - Renders `<PersonalAppSandbox>` inside `<iframe sandbox="allow-scripts">` (`srcDoc` with injected `window.alignApp` `postMessage` SDK and synchronized Align light/dark CSS variables, or `src` for `http(s)://` and `align-app://` entries) with zero Node/Electron imports.
   - Validates `align-app:request` messages (`getContext`, `createTask`, `getStorage`, `setStorage`, `readWork`, `fetch`) against `app.manifest.permissions` and replies via `align-app:response`.
