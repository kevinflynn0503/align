<div align="center">

<img src="apps/site/public/brand/align-mark.png" width="88" alt="Align" />

# Align

**Run Claude Code, Codex, and local CLI agents in parallel on one repo without branch collisions or buried prompts.**<br/>
Split work into channels on a plain-text `.work/nodes.yaml` tree, isolate code-writing tasks in
separate Git worktrees, and inspect candidate `+green / -red` diffs with check output before you merge.

[**Download Align v0.1.1 (`Align-mac-arm64.dmg`)**](https://github.com/kevinflynn0503/align/releases/download/v0.1.1/Align-mac-arm64.dmg) ·
[Release v0.1.1](https://github.com/kevinflynn0503/align/releases/tag/v0.1.1) ·
[Live Showcase](https://align-site.pages.dev/showcase/) ·
[Website](https://align-site.pages.dev/) ·
[Docs](https://align-site.pages.dev/docs/en/) ·
[简体中文](README.zh-CN.md)

<sub>Free (`$0`) · 100% open source · No Align account · Apple Developer ID signed &amp; notarized · Never edits `~/.claude` or `~/.codex`</sub>

<br/><br/>

<img
  src="https://align-site.pages.dev/assets/align_hero_demo.gif"
  alt="Align 8-second UI flow: channel work tree, Blackboard Needs you queue, candidate +31 -4 diff review, and passing checks"
  width="100%"
/>

<sub>
8-second continuous UI capture (built-in demo project on `@align/ui` + `@align/mock`):<br/>
`#desktop-shell` work tree → Blackboard <i>Needs you</i> queue →<br/>
`+31 -4` candidate diff &amp; passing `pnpm typecheck` / `pnpm test` checks.
</sub>

<br/><br/>

```bash
brew install --cask kevinflynn0503/tap/align
```

<sub>macOS 12+ on Apple Silicon (`arm64`) · Apple-notarized `Align.app` (`~156 MiB` DMG) · or <a href="https://github.com/kevinflynn0503/align/releases/download/v0.1.1/Align-mac-arm64.dmg">download `Align-mac-arm64.dmg` directly</a></sub>

<br/><br/>

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
![macOS Apple Silicon](https://img.shields.io/badge/macOS-Apple%20Silicon%20(arm64)-black?logo=apple)
[![Release](https://img.shields.io/github/v/release/kevinflynn0503/align?include_prereleases&label=release)](https://github.com/kevinflynn0503/align/releases)
[![CI](https://github.com/kevinflynn0503/align/actions/workflows/ci.yml/badge.svg)](https://github.com/kevinflynn0503/align/actions/workflows/ci.yml)
[![GitHub Stars](https://img.shields.io/github/stars/kevinflynn0503/align?style=social)](https://github.com/kevinflynn0503/align)

</div>

---

## Why 3+ parallel coding CLIs break down in raw terminal tabs

One coding CLI in one terminal tab works fine. Coordination breaks down when you run three or four
tasks across the same repository at once: two sessions overwrite the same checkout, an agent stalls
on a `[y/N]` prompt in tab 7 while you read tab 2, and nobody remembers whether a passing test ran
before or after the latest edit.

| Dimension | **Align (`.work/` + Git worktrees)** | **10 `tmux` panes** | **Cloud agent sandboxes** |
| --- | --- | --- | --- |
| **Project state** | Plain-text `.work/nodes.yaml`, `modules/*.md`, and `decisions/*.md` versioned in Git | Transient terminal scrollback across tabs | Vendor database tied to a hosted account |
| **Parallel code isolation** | Separate Git worktree per independent code-writing task, sealed as a candidate commit with configured checks | Manual `git worktree` scripts or shared-checkout collisions | Remote VM clones pushed back via PRs |
| **Waiting on you** | Channel **Blackboard → Needs you** queue for questions, permissions, and candidate diff reviews | Hidden prompts scattered across terminal panes | Split across web dashboards and PR notifications |
| **CLI &amp; model choice** | Mix 11 local CLIs side by side without modifying `~/.claude` or `~/.codex` | Any CLI, zero task dependency or review structure | Locked to one vendor's runner and compute billing |
| **Cost** | **`$0` · 100% open source** (each CLI uses your own provider login/billing) | `$0` · open source | Seat subscription + cloud VM credits |

## Run in 30 seconds (macOS Apple Silicon / `arm64`)

1. **Sign in to at least one local AI CLI** — for example
   [Claude Code](https://code.claude.com/docs/en/overview) (`claude`),
   [Codex](https://github.com/openai/codex) (`codex`), or
   [OpenCode](https://opencode.ai/) (`opencode`).
2. **Install the notarized app** — run `brew install --cask kevinflynn0503/tap/align` in your terminal, or download **[`Align-mac-arm64.dmg` (`v0.1.1`)](https://github.com/kevinflynn0503/align/releases/download/v0.1.1/Align-mac-arm64.dmg)** and drag **Align** into `/Applications`.
3. **Dispatch and review** — pick your front-desk or project lead agent, open a local Git
   repository, confirm tasks into `.work/nodes.yaml`, and inspect candidate diffs plus check output
   under **Blackboard → Needs you → Review changes** before merging.

### Trust, signing, and system boundaries

- **Signed &amp; Apple-notarized** — the official `Align-mac-arm64.dmg` (`v0.1.1`) is signed
  with an Apple Developer ID and notarized by Apple (`spctl` and `stapler` verified),
  so it opens without Gatekeeper workarounds.
  Keep Align inside `/Applications` so in-app updates (**Settings → About &amp; updates**) work.
  Right-clicking and choosing **Open** applies only to unsigned local builds.
- **No Align account &amp; zero dotfile pollution** — Align requires no registration,
  runs no Align cloud runner, and never writes to `~/.claude`, `~/.codex`,
  or `~/.config/opencode`.
  Skills, MCP servers, and task context are injected per run.
- **Platform &amp; billing scope** — desktop releases currently target
  **macOS on Apple Silicon (`arm64`) only** (no Intel Mac, Linux, or Windows build yet).
  Local coordination is not an offline LLM or an OS container boundary.
  Each CLI still uses its own provider login, network access, and quota.

## When a plain terminal or `tmux` is faster vs. when to use Align

Not every coding session needs a project board. Pick the lighter tool when it fits:

**Stay in a plain terminal or `tmux` when:**

- You are making a single, quick fix on one branch and reading `git diff` right in place.
- You develop on Linux, Windows, an Intel Mac, or over remote SSH where `tmux` runs natively everywhere.
- You need persistent panes for long-lived dev servers, file watchers, or log tails
  (`tmux` owns those; Align does not take over existing live `tmux` panes).
- A 20-line `git worktree` shell helper is enough and you never lose track of which spec or commit
  a test run covered.

**Use Align when:**

- Two or more local CLIs (such as Claude Code building a feature while Codex writes regression
  tests) work on the same repo in parallel and need isolated checkouts.
- Clarifying questions, permission requests, and finished patches keep stalling across terminal
  windows instead of landing in one **Needs you** queue.
- You want task dependencies (`depends_on`), pinned specs, and architectural decisions saved in
  `.work/` inside Git rather than lost in chat scrollback.
- You want every code run sealed as a candidate commit against your target branch
  (`baseBranch` or current branch) with check output tied to that exact revision before merging.

## Core views inside Align

<table>
<tr>
<td width="50%">
<b>Project overview &amp; 4 project tabs</b><br/>
Move across <i>Project overview</i>, <i>PR &amp; branches</i>,<br/>
<i>Execution workspaces</i> (active checkouts &amp; cleanup), and <i>Context</i>.<br/><br/>
<img src="docs/images/project-en-dark.png" alt="Project overview" />
</td>
<td width="50%">
<b>Project lead &amp; pinned context</b><br/>
Pin specs and decisions to a channel, discuss a goal with the project lead,<br/>
and confirm proposed tasks before writing to <code>.work/nodes.yaml</code>.<br/><br/>
<img src="docs/images/lead-en-dark.png" alt="Project lead conversation" />
</td>
</tr>
<tr>
<td width="50%">
<b>Local CLI squad, skills &amp; MCP</b><br/>
Pair each agent role with a local CLI, model, skills, and permissions. Check running, waiting, or idle status at a glance.<br/><br/>
<img src="docs/images/agents-en-dark.png" alt="Agents" />
</td>
<td width="50%">
<b>Candidate diff &amp; check review</b><br/>
Inspect unified or split diffs, target-branch alignment, and check logs before merging a candidate commit or sending it back with feedback.<br/><br/>
<img src="docs/images/review-en-dark.png" alt="Review" />
</td>
</tr>
</table>

## Adapted local agent CLIs

Claude Code · Codex · OpenCode · Cursor Agent · GitHub Copilot · Kimi Code · Kiro · Antigravity · Hermes Agent · Pi · DeepSeek Harness

## How a task flows from goal to merge

```mermaid
flowchart LR
  You -->|goal + context| Lead[Project lead]
  Lead -->|proposal| You
  You -->|confirm to .work/| Tree[Channel work tree]
  Tree -->|code task A| E1[Executor · Git worktree A]
  Tree -->|code task B| E2[Executor · Git worktree B]
  E1 & E2 -->|candidate commit| Review[Configured checks + diff review]
  Review -->|merge or send back| Target[(Target branch)]
```

1. Pin specs or constraints in **Context** and describe your goal to the project lead.
2. Confirm the proposed tasks, dependencies, and acceptance criteria into `.work/nodes.yaml`.
3. Independent code-writing tasks dispatch in parallel into separate Git worktrees with Align's 6
   built-in collaboration skills and `align` MCP tools attached (discussions and read-only turns
   stay lightweight without extra branches).
4. Questions, permission prompts, and finished candidates surface in **Blackboard → Needs you**.
5. Configured checks run against the candidate commit; inspect the diff and check logs (or assign
   a `reviewer`-role agent for a second-model pass), then merge into your target branch or send the
   run back.

## Build from source

Requirements: Node.js `24.18.x`, pnpm `11.17.0` (`corepack enable`), Go `1.26+`.

```sh
git clone https://github.com/kevinflynn0503/align.git
cd align
pnpm install
pnpm dev                                   # desktop app against the real Host and your local CLIs
pnpm --filter @align/ui dev                # UI only, against the mock Host
pnpm verify                                # format, lint, architecture, docs, types, tests, build
pnpm --filter @align/desktop package:mac   # local DMG in apps/desktop/release/
```

## Repository layout

| Path | Contents |
| --- | --- |
| `apps/desktop` | Electron app, windows, Host process, packaging |
| `apps/site`, `apps/docs` | Website, interactive showcase, and documentation |
| `packages/contracts` | Object model, Host interface, events, and commands |
| `packages/real-host` | Work records, CLI runtimes, Git workspaces, verification, MCP, and skills |
| `packages/ui` | Product UI shared by desktop and browser |
| `packages/mock` | Mock Host for UI development, tests, and the website demo |
| `packages/plugin-kernel` | Personal apps and DeepSeek Harness client plugin sandbox |
| `packages/cli` | The `align` command |
| `resources` | Project templates and built-in skills |
| `tooling`, `third_party` | Check scripts and vendored upstream agent runtime source |

## Engineering guides &amp; honest comparisons

- [How to Run Claude Code and Codex in Parallel on One Mac Repo Without Corrupting Files or Git State](https://align-site.pages.dev/guides/claude-code-vs-codex-parallel)
- [Align vs. `tmux` and Handwritten `git worktree` Scripts: An Honest Trade-Off Guide](https://align-site.pages.dev/guides/align-vs-tmux-and-git-worktree)
- [How to Review AI Coding Agent Diffs Before Merging: 4 Mandatory Checks and Candidate Workflow](https://align-site.pages.dev/guides/how-to-review-ai-agent-diffs)
- [Align vs. Cloud Agent Sandboxes &amp; Raw Tmux](https://align-site.pages.dev/vs/cursor-and-tmux)

## Contributing &amp; maintainer

Align is a pure open-source project (`$0`, no paid tiers). If it saves you from juggling terminal
panes across parallel coding agents, a **GitHub Star** helps other local-first developers find it.

Issues, bug reports, and pull requests are welcome — read [CONTRIBUTING.md](CONTRIBUTING.md) first.
Report security issues privately via [SECURITY.md](SECURITY.md), and see
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community guidelines. Created and maintained by
[Kevin](https://kevinflynn.pages.dev/).

## License

Align's original code is licensed under the [Apache License, Version 2.0](LICENSE). The repository
is **not** Apache-2.0 as a whole:

- `third_party/multica/` (the unmodified Multica source the agent runtime is built from, with the
  patches in [PATCHES.md](third_party/multica/PATCHES.md) applied at build time) and the files
  listed in [DERIVED.md](third_party/multica/DERIVED.md) come from
  [Multica](https://github.com/multica-ai/multica) and are under the complete Multica License,
  which restricts hosted-service and commercial embedded distribution.
- `packages/plugin-kernel` includes MIT-licensed code derived from DeepSeek Harness.

Pinned upstream sources, licenses, checksums, and change records live in [third_party/](third_party/). See [NOTICE](NOTICE) for full attribution.

## Acknowledgements

Built on [Multica](https://github.com/multica-ai/multica): its daemon is the core of Align's local agent runtime.
