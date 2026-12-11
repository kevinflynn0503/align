# Introduction

Align is a local desktop app. It ships no model and needs no account. It organizes the AI CLIs already installed and signed in on your computer (Claude Code, Codex and more). Each one works in its own git worktree. You set goals, confirm plans and review results.

## The problem

When several agents edit one repository, three things usually go wrong:

- Nobody can say who is doing what.
- Two agents edit the same file, and you find the conflict only at merge time.
- Conclusions are scattered across chats, and days later nobody remembers why something was decided.

Align records "what to do" in one work tree, gives each task its own worktree, and keeps "what is decided" (context) and "what is happening now" (blackboard) in separate places.

## Seven nouns

| Noun | What it is |
| --- | --- |
| Project | One git repository. Its definition, work and materials live in the repository's `.work/` directory. |
| Channel | A business area inside a project, written `#workbench`. Each channel has its own work tree, context and blackboard. |
| Work tree | The single list of everything to do: features, issues, designs, research, tasks, in a hierarchy. |
| Context | Documents that need to align with people: definitions, designs, architecture, decisions. Each has an owner and a status. |
| Blackboard | Live state of a channel: who is running, which paths are claimed, what is stuck. Short-term only. |
| Needs you | Things only you can decide: permission requests, agent questions, changes to review, blockers. |
| Apps | Notes, memories, and personal apps you build. They can be pinned to a channel. |

These seven words keep the same meaning on every page. See [Concepts](/en/concepts) for details.

## How it differs from chat clients

| | Chat client | Align |
| --- | --- | --- |
| Unit of work | One conversation | One node in the work tree |
| Parallelism | Open several windows by hand | One worktree per task; up to 4 in parallel per repository by default |
| Records | Scattered in chats | Work, decisions and context are written to the repository's `.work/` and can be versioned |
| Who merges | Copy and paste | You read the diff and click merge; a person always confirms the merge |
| Models and accounts | Built into the client | Your already signed-in local CLIs; their global config is never changed |

## Three tiers

| Tier | Role | What it does |
| --- | --- | --- |
| Project · Lead | `coordinator`, default name Ada | Always on. Proposes the work tree and dispatches with `task_dispatch`. The supervision loop wakes it when child runs finish, fail or wait for a person |
| Channel · Owner | The agent set as `owner` of a channel or node | When dispatching, tasks go to it by default. A task's own assignee wins; otherwise the nearest ancestor node with an owner |
| Task · Executor | `worker` | A fresh session, and its own git worktree and branch, per task. "Send back" resumes the same session |

```mermaid
flowchart TD
  L["Project · Lead (coordinator, default Ada)"] -->|proposes work tree, task_dispatch| O["Channel · Owner (a node's owner)"]
  O -->|default assignee for tasks under it| X1["Task · Executor (worker): own session + own worktree"]
  O --> X2["Task · Executor (worker): own session + own worktree"]
  X1 -.->|finished / failed / waiting wakes| L
  X2 -.-> L
```

There is also a `reviewer` role, which gets the `align-adversarial-reviewer` skill. Nothing triggers it automatically; you dispatch a task to it by hand.

A channel owner is only a default dispatch target. It is not a standing role with its own session or memory. Tasks coordinate through the blackboard, and any run can also message a task directly with `task_send`.

## One piece of work

```mermaid
flowchart LR
  A[You write a goal] --> B[Coordinator proposes a plan]
  B --> C{You confirm}
  C -->|Accept and write| D[Work tree]
  D --> E[Dispatch]
  E --> F[Agent works in its own worktree]
  F --> G[Needs you / review]
  G -->|Merge| H[Main branch]
  G -->|Send back| F
```

## What Align does not do

- It does not implement a model loop. Models, permission prompts and session resume are the CLI's own.
- It needs no cloud account and uploads no code.
- It never writes to `~/.claude`, `~/.codex` or `~/.config/opencode`. Anything Align injects goes through per-run directories, command-line arguments, environment variables and reversible marker blocks.

Next: [Quick start](/en/quick-start).
