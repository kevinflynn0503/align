# Align

A local desktop workbench for running the AI coding CLIs you already use — Claude Code, Codex,
OpenCode, Cursor and others — on one project at the same time.

[简体中文](README.zh-CN.md) · [Website](https://align-site.pages.dev) ·
[Docs](https://align-site.pages.dev/docs/en/) · [Releases](https://align-site.pages.dev)

- No account and no cloud service. Align runs on your machine and drives the CLIs you have
  installed and signed in to.
- Work is organised as a tree: projects, channels, work items and sub-tasks, each with priority,
  status and assigned agents.
- Each task runs in its own Git worktree. Results come back as a candidate commit for you to review
  and merge.
- Project definitions, work items and notes are plain files in the repository (`.work/`). Run logs
  and app state stay outside it (`~/.align/`).

> **Status: early preview (v0.1).** macOS on Apple Silicon is the only platform tested so far. The
> Windows installer is built by CI but has not been tested.

## Install

Download the latest `.dmg` (macOS) or `.exe` (Windows) from [Releases](https://align-site.pages.dev).

The builds are not notarized. On macOS, right-click `Align.app` and choose **Open** the first time.

You also need at least one supported CLI installed and signed in, for example `claude` or `codex`.
Browsing and editing a project's work tree works without one.

## Supported CLIs

Every CLI runs through Align's agent runtime (`align-runtime`), which Align's Host starts and
serves: Claude Code, Codex, DeepSeek Harness, Kiro, Antigravity, OpenCode, Cursor, GitHub Copilot,
Kimi, Hermes Agent and Pi. Images and files you attach to a message reach the agent, and files an
agent hands back appear in the conversation.

Align never writes to your global CLI configuration (`~/.claude`, `~/.codex`,
`~/.config/opencode`). Skills, MCP servers and instructions are injected per run through a run
directory, arguments and environment variables.

## How a task runs

1. You describe a goal to the coordinator agent.
2. The coordinator proposes a split into work items with acceptance criteria. You accept it and it
   is written to `.work/`.
3. Dispatched items run in parallel, each in its own worktree on branch `agent/<task>`, with the
   built-in role skills and the `align` MCP server attached.
4. Questions and permission requests from agents appear in one inbox.
5. When a run ends, Align produces a candidate commit, syncs the target branch and runs the
   project's checks. You review the diff and merge or send it back.

Known limits: proposals can be accepted or dismissed but not edited in place; merging always needs
a person; path claims warn about overlap but do not block it; cross-model review must be dispatched
by hand.

## Build from source

Requirements: Node.js `24.18.x`, pnpm `11.17.0` (`corepack enable`), Go `1.26+`.

```sh
pnpm install
pnpm dev                          # desktop app against the real Host and your local CLIs
pnpm --filter @align/ui dev       # UI only, against the mock Host
pnpm verify                       # format, lint, architecture, docs, types, tests, build
pnpm --filter @align/desktop package:mac   # DMG in apps/desktop/release/
```

## Repository layout

| Path                     | Contents                                                     |
| ------------------------ | ------------------------------------------------------------ |
| `apps/desktop`           | Electron app, windows, Host process, packaging               |
| `apps/site`, `apps/docs` | Website and documentation                                    |
| `packages/contracts`     | Object model, Host interface, events and commands            |
| `packages/real-host`     | Work records, CLI runtimes, Git workspaces, MCP and skills   |
| `packages/ui`            | The product UI, shared by desktop and browser                |
| `packages/mock`          | Mock Host for UI development, tests and the website demo     |
| `packages/plugin-kernel` | Personal apps and DeepSeek Harness plugin sandbox            |
| `packages/cli`           | The `align` command                                          |
| `resources`              | Project templates and built-in skills                        |
| `tooling`, `third_party` | Check scripts, vendored upstream source (agent runtime)      |

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Report
security problems privately as described in [SECURITY.md](SECURITY.md). Community guidelines are in
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

Align's original code is under the [Apache License 2.0](LICENSE). The repository is **not**
Apache-2.0 as a whole:

- `third_party/multica/` (the unmodified Multica source the agent runtime is built from, with the
  patches in [PATCHES.md](third_party/multica/PATCHES.md) applied at build time) and the files
  listed in [DERIVED.md](third_party/multica/DERIVED.md) come from
  [Multica](https://github.com/multica-ai/multica) and are under the complete Multica License,
  which restricts hosted-service and commercial embedded distribution. Align is built on Multica.
- `packages/plugin-kernel` includes MIT-licensed code derived from DeepSeek Harness.

Pinned upstream sources, licenses, checksums and change records are in
[third_party/](third_party/). See [NOTICE](NOTICE) for attribution.

## Acknowledgements

Align is built on [Multica](https://github.com/multica-ai/multica): its daemon is the core of
Align's agent runtime.
