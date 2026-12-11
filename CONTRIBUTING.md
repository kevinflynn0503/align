# Contributing to Align

Thanks for your interest. Align is a local desktop workbench that orchestrates CLI agents you have
already installed and signed in to. This page covers what you need to build it, check it and send a
change. The binding repository rules live in [AGENTS.md](AGENTS.md); read it before a non-trivial
change.

## Prerequisites

| Tool    | Version                                                                    |
| ------- | -------------------------------------------------------------------------- |
| Node.js | `24.18.x` exactly (`.node-version`, `engines` in `package.json`)           |
| pnpm    | `11.17.0` (`packageManager`; `corepack enable` picks it up)                |
| Go      | as in `third_party/multica/<commit>/server/go.mod` — builds `align-runtime` |
| OS      | macOS on Apple Silicon is the only tested desktop target; CI runs macOS 15 |

`engineStrict` is on, so `pnpm install` fails on any other Node major/minor. A real agent CLI
(`claude`, `codex`, `opencode`, …) is only needed to drive real runs; browsing and UI work use the
mock Host.

## Setup and everyday commands

```sh
pnpm install

pnpm --filter @align/ui dev     # UI against the mock Host (where design work happens)
pnpm dev                        # Electron desktop app against the real Host
pnpm --filter @align/site dev   # product site

pnpm verify                     # format, lint, rule checks, docs, typecheck, tests, build
pnpm e2e                        # Playwright UI flows (run `pnpm exec playwright install chromium` once)
```

`pnpm dev` and packaging compile the agent runtime (`align-runtime`) with Go, so Go must be on your `PATH` for them;
`pnpm test` runs against a fake daemon and does not need Go. `pnpm verify` is what CI runs; please
run it before opening a pull request.

## Making a change

1. Open an issue first for anything larger than a small fix, so the approach can be agreed.
2. Keep one concern per pull request. Follow the module boundaries in `AGENTS.md`.
3. Tests assert behaviour, not implementation; UI tests render for real and query by role/name.
   The seven main-path tests in `packages/ui/src/workbench.test.tsx` gate UI work.
4. UI copy is Chinese written inline as `msg("中文")` with the English in
   `packages/ui/src/lib/i18n.en.ts`; `pnpm test:tooling` fails when either side is missing.
5. Never commit runtime state, user data, logs, credentials or build output. Run data lives in
   `~/.align`, outside the repository.
6. Do not copy code from other projects without a verified license, a pinned revision, original
   paths, checksums and a change record under `third_party/` (see `third_party/README.md`).

## Licensing of contributions

By submitting a contribution you agree that it is licensed under the same terms as the files it
changes:

- original Align code: [Apache License 2.0](LICENSE);
- `third_party/multica/` and files whose header says they derive from
  Multica: the complete Multica License shipped in `third_party/multica/` (see [NOTICE](NOTICE));
- `third_party/dsh/` and other vendored slices: their own upstream license.

You confirm that you have the right to submit the work under those terms.

## Reporting security issues

Please do not file public issues for vulnerabilities; follow [SECURITY.md](SECURITY.md).

## Code of conduct

Participation is governed by our [Code of Conduct](CODE_OF_CONDUCT.md).
