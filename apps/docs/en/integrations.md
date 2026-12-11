# Integrations

Align drives the CLIs already installed and signed in on your computer. Their model loops, permission modes, session resume and instruction-file reading are the CLI's own.

## Supported CLIs

| Name | Binary | Protocol | Install | Sign in | Notes |
| --- | --- | --- | --- | --- | --- |
| Claude Code | `claude` | stream-json | `npm install -g @anthropic-ai/claude-code` | `claude auth login` | Permission modes: plan, default, acceptEdits, bypassPermissions |
| Codex | `codex` | app-server (JSON-RPC) | `npm install -g @openai/codex` | `codex login` | Also looks for `codex` inside the macOS ChatGPT.app and Codex.app |
| OpenCode | `opencode` | ACP (`opencode acp`) | `npm install -g opencode-ai` | `opencode auth login` | |
| GitHub Copilot | `copilot` | ACP (`copilot --acp`) | `npm install -g @github/copilot` | Follow the CLI's prompt | |
| Cursor Agent | `cursor-agent` | ACP (`cursor-agent acp`) | `curl https://cursor.com/install -fsS \| bash` | Follow the CLI's prompt | |
| Kimi Code | `kimi` | ACP (`kimi acp`) | See vendor guide | Follow the CLI's prompt | |
| Hermes Agent | `hermes` | ACP (`hermes acp`) | See vendor guide | Follow the CLI's prompt | |
| Kiro | `kiro-cli` | ACP (`kiro-cli acp`) | See vendor guide | Follow the CLI's prompt | Probe timeout is 90 seconds, longer than the others; also looks inside the macOS Kiro CLI.app |
| DeepSeek Harness | `dsh` | stdio JSONL | See vendor guide | Follow the CLI's prompt | No live permission-approval channel; also looks inside the macOS DeepSeek Harness.app |
| Antigravity | `agy` | Native adapter | See vendor guide | Follow the CLI's prompt | No interactive permission control; no native MCP injection or image input |
| Pi | `pi` | One-shot (one-shot JSONL) | See vendor guide | Follow the CLI's prompt | For batch or read-only work; no permission modes |

"See vendor guide" means Align has no built-in stable install command for it. Check that CLI's official docs.

### How Align finds them

1. It looks for the binary in the table on your PATH.
2. It runs `--version` to confirm it works. ACP CLIs also get an ACP initialize probe.
3. Some CLIs have a login check (Claude Code, Codex, OpenCode). A signed-out CLI is flagged on its card.
4. In Settings you can set the binary path by hand.

After you install a new CLI, switch back to Align and it re-probes automatically.

### Four permission classes

Permission mode names differ by CLI. Align groups them into four classes:

| Class | Meaning |
| --- | --- |
| Read-only | Analyze only, change no files |
| Ask before write | Ask you for every change |
| Accept edits | Edits pass automatically |
| Full access | Never ask |

For ACP CLIs, the modes come from the CLI in the session.

## MCP

An agent can use two kinds of MCP tools:

- **The CLI's own MCP**: MCP servers you configured in the CLI. Align does not rewrite them. Project-level MCP servers can be registered in `.work/mcp.yaml`, which stores environment variable names only, never secrets.
- **Align's built-in `align` MCP**: injected by the Host on every run. It lets agents read and write the work tree, blackboard and context.

::: info CLIs without native MCP injection
Antigravity has no native MCP injection.
:::

### `align` MCP tools

The same commands exist as the `align` command line. Agents should call the MCP tools directly first.

**Every run gets the same tools** (there are no levels or per-turn restrictions; the skills below are advice, not permissions)

| Tool | Purpose |
| --- | --- |
| `task_get` | Read a task: title, acceptance criteria, node context, check commands |
| `task_progress` | Report one line of progress to the task timeline |
| `task_ask` | Ask the human or request approval; blocks until answered |
| `task_done` | Declare completion with a summary; changes are collected into a candidate commit |
| `task_decision` | Append a decision to `.work/decisions/<node>.md` |
| `task_list`, `task_update` | List tasks; any run may update a task, but never to done or review (task_done hands the candidate to review) |
| `task_create` | Create a task in any channel |
| `review_verdict` | Hand in a review verdict on a candidate: pass, or changes requested with findings |
| `task_send`, `task_wait` | Message a task, wait for its stop point |
| `area_list`, `area_get` | Read nodes |
| `board_read`, `board_claim`, `board_post` | Read the blackboard, claim paths, post to it |
| `context_register`, `context_health` | Register context, run a health check |
| `channel_pin`, `channel_unpin` | Pin or unpin items on a channel's top bar |
| `memory_list`, `memory_save` | Read and save global memories |
| `app_inspect`, `app_list`, `app_get` | Read the personal-app contract and list |
| `agent_list` | List the team and its state |
| `file_read`, `file_write` | Read and write repository files |
| `doctor` | Self-check |

**More tools, available to every run too**

| Tool | Purpose |
| --- | --- |
| `task_create`, `task_dispatch` | Create and dispatch tasks |
| `area_create` | Create a node |
| `brief_get`, `brief_update` | Read and rewrite the shared understanding; `brief_get` also returns open annotations not yet turned into tasks |
| `context_archive` | Archive context (only after a person agrees) |
| `report` | Report to the person |
| `run_stop` | Stop a run |
| `app_save`, `app_pin`, `app_unpin`, `app_remove` | Manage personal apps |

## Skills

Align ships 6 collaboration skills in `resources/skills/`. Each run gets the ones for its role, plus a core `align` command skill.

| Skill | Purpose | Who gets it |
| --- | --- | --- |
| `align-core` | Core protocol: three agent levels, work-tree updates, blackboard, reporting, global memory | All roles |
| `align-coordinator` | Coordinator protocol: align shared understanding, split tasks by channel and path boundary, review candidate deliveries | Coordinator |
| `align-channel-worker` | Channel worker protocol: read acceptance criteria, implement and verify in an isolated worktree, report with discipline | Workers |
| `align-adversarial-reviewer` | Cross-model adversarial review: zero assumed trust, audit against acceptance criteria and test evidence | Reviewer role |
| `align-app-creator` | Personal-app protocol: `app_inspect`, `app_save`, `app_pin` | Coordinator |
| `align-context-curator` | Context curation: maintain decision docs, pin standards, distill global memory, produce health proposals | Coordinator, reviewer, workers |

Role to skills:

| Role | Skills injected |
| --- | --- |
| Coordinator | core, coordinator, app-creator, context-curator |
| Reviewer | core, adversarial-reviewer, context-curator |
| Other workers | core, channel-worker, context-curator |

How skills are injected depends on the CLI: Claude Code gets a plugin directory; Codex and Pi get a reversible marker block in `AGENTS.md`; the others get their agents-skills directory. All injection is scoped to a single run and never touches your global config.
