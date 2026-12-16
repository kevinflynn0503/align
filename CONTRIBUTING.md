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

## From fork to merge

1. Fork this repository. Create a topic branch from the latest upstream `main`
   in your fork. For example, after cloning your fork:
   ```sh
   git remote add upstream https://github.com/kevinflynn0503/align.git  # once
   git fetch upstream main
   git switch -c fix/short-description upstream/main
   # Make, test and commit your changes, then:
   git push -u origin HEAD
   ```
2. Open a PR against `kevinflynn0503/align:main`. Use a draft for work in progress.
   Explain the user-visible difference and include reproduction steps or screenshots
   for UI changes. Redact private paths, prompts and project data.
3. The `verify` check runs the workspace gate and the built desktop tests. The
   `e2e` check exercises browser journeys. GitHub may hold a first-time contributor's
   run until a maintainer reviews the diff and authorizes CI. No deployment credentials
   are needed. If a check fails, link the failing step rather than just rerunning it.
4. Mark the PR ready for review. CODEOWNERS requests a maintainer review for
   outside contributions. Push fixes to the same branch and resolve conversations.
   If the base has moved, update your branch from upstream and let CI run again.

### Maintainers

- Inspect workflow, install-script and dependency changes **before** allowing CI on
  an external PR. Approving a workflow run is not approval to merge.
- Review the latest diff and the test evidence. AI review is advisory; the
  maintainer decides whether to merge. There is no second-approver requirement
  while the project has one maintainer.
- Only after review, choose **Squash and merge**, or **Enable auto-merge** for
  that PR if required checks are pending. Do not bypass checks. A changed head
  needs another look. Never enable auto-merge for all incoming contributions.
- Merging to `main` runs CI. Relevant site changes also trigger the GitHub Pages
  workflow. The Cloudflare production site is deployed separately. Merging a PR
  does not publish an app update: the release workflow prepares a draft from a
  version tag or a manual run. Check the signed artifacts before publishing.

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
