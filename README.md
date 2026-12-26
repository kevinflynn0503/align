<div align="center">

<img src="apps/site/public/brand/align-mark.png" width="96" alt="Align" />

# Align

**One workbench for the AI coding agents you already use.**<br/>
Claude Code, Codex, OpenCode, Cursor and more — on one project, side by side, organised as a tree.

[![Release](https://img.shields.io/github/v/release/kevinflynn0503/align?include_prereleases&label=release)](https://github.com/kevinflynn0503/align/releases)
[![CI](https://github.com/kevinflynn0503/align/actions/workflows/ci.yml/badge.svg)](https://github.com/kevinflynn0503/align/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0%20%2B%20Multica-blue)](#license)
![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-black?logo=apple)

[**Download for macOS**](https://github.com/kevinflynn0503/align/releases/latest/download/Align-mac-arm64.dmg) ·
[Website](https://align-site.pages.dev/) ·
[Docs](https://align-site.pages.dev/docs/en/) ·
[简体中文](README.zh-CN.md)

<img src="docs/images/channel-en-dark.png" alt="Channel work tree" width="100%" />

</div>

## Why Align

You already have strong coding agents. What is missing is a place to run several of them on one
real project without losing track: who is doing what, what is waiting on you, and what changed.

- **Local and yours.** No account, no cloud. Align drives the CLIs you installed and signed in to.
- **A tree, not a chat log.** Projects split into channels and tasks; each task has an owner, a
  state and acceptance criteria, stored as plain files in your repo (`.work/`).
- **Parallel, isolated runs.** Every task runs in its own Git worktree and comes back as a
  candidate commit you review and merge.
- **Layered agents.** A front desk that sees all your projects, a lead per project, a lead per
  channel, and executors per task — each with the right conversation memory.

## Features

<table>
<tr>
<td width="50%"><b>Project overview</b><br/>Progress, running agents, what waits on you and what is ready to review, on one page.<br/><br/><img src="docs/images/project-en-dark.png" alt="Project overview" /></td>
<td width="50%"><b>Talk to the project lead</b><br/>Describe a goal; the lead proposes channels and tasks, you confirm, it dispatches.<br/><br/><img src="docs/images/lead-en-dark.png" alt="Project lead conversation" /></td>
</tr>
<tr>
<td width="50%"><b>Your squad of agents</b><br/>Each agent is a CLI, a model, skills and permissions. See who is running, waiting or idle.<br/><br/><img src="docs/images/agents-en-dark.png" alt="Agents" /></td>
<td width="50%"><b>Review before anything lands</b><br/>Runs end as candidate commits on their own branch; checks run, you review the diff and merge.<br/><br/><img src="docs/images/review-en-dark.png" alt="Review" /></td>
</tr>
</table>

## Install

1. Download **[Align for macOS (Apple Silicon)](https://github.com/kevinflynn0503/align/releases/latest/download/Align-mac-arm64.dmg)** and drag it to Applications.
2. Install and sign in to at least one agent CLI, for example
   [Claude Code](https://docs.anthropic.com/en/docs/claude-code) or [Codex](https://github.com/openai/codex).
3. Open Align, pick your front-desk agent, open a repository.

Align updates itself: new versions download in the background and apply on the next restart
(**Settings → About & updates**).

> **Status: early preview.** macOS on Apple Silicon only for now. Releases are signed with a Developer ID and notarized, so Align opens normally; keep it in Applications so in-app updates work.

## Supported agent CLIs

Claude Code · Codex · OpenCode · Cursor · GitHub Copilot · Kimi · Kiro · Antigravity · Hermes
Agent · Pi · DeepSeek Harness

Align never writes to your global CLI configuration (`~/.claude`, `~/.codex`, …). Skills, MCP
servers and instructions are injected per run.

## How a task runs

```mermaid
flowchart LR
  You -->|goal| Lead[Project lead]
  Lead -->|proposal| You
  Lead -->|dispatch| E1[Executor · worktree]
  Lead -->|hand a channel| CL[Channel lead]
  CL -->|dispatch| E2[Executor · worktree]
  E1 & E2 -->|candidate commit| Review[Checks + your review]
  Review -->|merge| Main[(main)]
```

1. You describe a goal to the project lead.
2. It proposes channels and tasks with acceptance criteria; you accept and they are written to `.work/`.
3. Tasks run in parallel, each in its own worktree, with Align's skills and MCP tools attached.
4. Questions and permission requests land in one inbox.
5. A finished run becomes a candidate commit; checks run; you review and merge or send it back.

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
