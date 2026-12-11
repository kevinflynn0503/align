# @align/desktop

Electron shell around `@align/ui`. The main process owns one
`RealHost` (`@align/real-host`); the preload exposes a narrow bridge;
the renderer wraps it back into the `Host` interface (`src/renderer/ipc-host.ts`).

```bash
pnpm --filter @align/desktop dev          # Electron with HMR for the UI
pnpm --filter @align/desktop package:dir  # unpacked app under release/
```

The last opened repository is remembered in `userData/last-project.json`.
Runtime facts (runs, workspaces, inbox, reviews) live under `~/.align/`.
