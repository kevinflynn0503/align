# Align's modifications to Multica

Align's agent runtime (`align-runtime`) is built from the Multica server tree
vendored unmodified in `49aeaac259a17c95465cab7f9924a63d52951a42/` (see
`source.json` and that directory's `ORIGIN.json`). The vendored copy is never
edited. At build time `apps/desktop/scripts/build-align-runtime.mjs` (through
`tooling/scripts/align-runtime-source.mjs`) copies `server/` into
`apps/desktop/out/align-runtime-src/`, applies the steps below in order and
builds `./cmd/multica` as `align-runtime`. A patch that no longer applies, or a
rename rule that no longer matches anything, fails the build.

Why: Align is built on Multica and keeps reusing its daemon, but presents one
product. Multica's name must not reach the person using Align or the agents it
runs, and the daemon must not write outside Align's own state directory. The
acknowledgement of Multica stays in `README.md`, `README.zh-CN.md` and `NOTICE`
(Multica License condition 1c), and the complete Multica LICENSE and NOTICE ship
with the binary.

As Apache-2.0 §4(b) requires, every modified Go file carries the line
`// Modified by Align: see third_party/multica/PATCHES.md.` (patched files get
it from the patch, renamed files from the rename step) and every file Align adds
starts with `// Added by Align: …`.

## 1. `patches/0001-runtime-home.patch`

- `server/internal/cli/config.go`: a new `ALIGN_RUNTIME_HOME` environment
  variable (`cli.RuntimeHomeEnv`) roots the profile layout (`profiles/<name>/`
  with `config.json`, pid, logs, `daemon.id`) in that directory instead of
  `~/.multica`. A task's own `…_TASK_CONFIG_ROOT` still wins.
- `server/cmd/multica/cmd_daemon.go`: `profilesRootDir` follows the same root.

Why: the Host sets `ALIGN_RUNTIME_HOME=<stateDir>/runtime`, so nothing is
written under the user's home directory and closing the Host removes only its
own profile.

## 2. `patches/0002-embedded-chat.patch`

- Adds `server/internal/daemon/execenv/align_embedded.go`: `AlignEmbedded()`
  (true when the Host sets `ALIGN_RUNTIME_EMBEDDED=1`), `AlignCLICommand()` and
  the runtime brief for an embedded chat task: the agent's identity and
  instructions, its skills, and how to download attachments and upload files
  with `"$ALIGN_RUNTIME_CLI_PATH" attachment download|upload`.
- `server/internal/daemon/execenv/runtime_config_sections.go`: in embedded mode
  a chat task's brief is that brief only (no platform sections about issues,
  comments, mentions, wakeups or the platform CLI).
- Adds `server/internal/daemon/align_embedded.go`: the per-turn prompt of an
  embedded chat task: selected skills, the person's message and the list of its
  attachments (id, filename, content type) with the download command.
- `server/internal/daemon/prompt.go`: `buildChatPromptWithOptions` uses it in
  embedded mode (no "chat assistant for a … workspace" line, no channel or
  issue instructions).

Why: chat tasks are the only kind Align sends; the agent should read Align's
instructions and nothing that refers to a platform it is not running in.

## 3. Rename of product-name strings (mechanical)

`tooling/scripts/align-runtime-source.mjs` (`RULES`) rewrites the contents of
string literals in every non-test `.go` file; comments, identifiers, struct tags
and the module path `github.com/multica-ai/multica` are untouched. In order:

| From | To | Effect |
| --- | --- | --- |
| `MULTICA_` | `ALIGN_RUNTIME_` | every environment variable the daemon reads or sets for a task (`ALIGN_RUNTIME_TOKEN`, `…_SERVER_URL`, `…_CLI_PATH`, `…_TASK_ID`, `…_GC_ENABLED`, `…_<CLI>_PATH`, …); the CLI reads the same names |
| `MULTICA-RUNTIME` | `ALIGN-RUNTIME` | the marker around the brief in `CLAUDE.md` / `AGENTS.md` |
| `refs/multica/` | `refs/align/` | hidden refs worktree mode writes into the user's repository |
| `multica: ` (literal start) | `align: ` | commit messages worktree mode writes |
| `.multica` | `.align-runtime` | sidecar directories and files in a work directory |
| `__multica_` | `__align_` | hook helper arguments |
| `multica-` / `-multica` | `align-` / `-align` | managed-block markers, temp-dir prefixes, client names |
| `Multica` / `MULTICA` | `Align` / `ALIGN_RUNTIME` | product name in messages, git identity, trailers |
| `multica` | `align-runtime` | the CLI's own name in usage text and messages |

Why: these strings reach the agent (instructions, environment, help text), the
user's repository (refs, commit messages, sidecars) or logs and errors the Host
shows. A mechanical rule keeps the patches small and survives upstream edits.

## Upgrading

Point `source.json` at the new commit, re-vendor, then run
`node apps/desktop/scripts/build-align-runtime.mjs`. Refresh a patch that fails
to apply against the new tree (keep its intent and its notice line) and drop a
rename rule only if upstream removed every string it matched.
`node --test tooling/scripts/align-runtime-source.test.mjs` checks the patch
set against the vendored tree.

- Upstream hosted-service and telemetry hosts (`*.multica.ai`) in string literals become `align.invalid`, a reserved name that never resolves: Align never contacts them.
