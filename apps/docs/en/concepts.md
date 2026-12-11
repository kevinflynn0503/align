# Concepts

## Projects and channels

A **project** is a git repository. Align puts a `.work/` directory in it:

| Location | Content |
| --- | --- |
| `.work/project.yaml` | Project settings: parallel limit, check commands, merge strategy and more |
| `.work/definition.yaml` | Node types, states and relations |
| `.work/nodes.yaml` | The work tree: all nodes |
| `.work/context.yaml` | The context index |
| `.work/decisions/` | Decision records, one file per node, append-only |
| `.work/notes/` | Notes |

These are plain text. You can commit and review them. Run records, the blackboard, global memories and personal-app sources live outside the repository in `~/.align/`, so the repository stays clean.

A **channel** is a business area inside a project, such as `#workbench` or `#engine`. A project splits into several channels. Each channel has its own work tree, context and blackboard. The `#` entries in the left sidebar are channels.

## Work tree and node types

The work tree is the single list of everything to do. The tree, the graph and the detail view all read the same record. There is no second board.

Node types are defined in `.work/definition.yaml`. This project's definition has:

| Type | Used for | States |
| --- | --- | --- |
| Project | Root node | active, paused, archived |
| Module | Long-lived scope | same |
| Feature (需求) | Something to build | draft, ready, in progress, blocked, review, done, canceled |
| Issue (缺陷) | A real problem | to triage, to fix, fixing, blocked, to verify, closed, canceled |
| Design | Plans and prototypes | same as feature |
| Research | Reading, comparison, experiments | same as feature |
| Task | The smallest unit an agent runs | same as feature |

Each type says which parent types it can sit under. If you put one in the wrong place, the UI tells you the type cannot go under that parent.

Nodes have five kinds of relations:

| Relation | Meaning |
| --- | --- |
| `parent` | Single ownership; no cycles |
| `depends_on` | Depends on another piece of work; no cycles. A task does not start until its dependencies are done |
| `affects` | Links affected modules or work without copying the object |
| `inputs` | Context entries adopted for this work |
| `outputs` | Results actually produced and registered |

You can edit `definition.yaml` to change types and states.

## Context

Context is documents that need to align with people: definitions, designs, architecture, decisions. Each entry is registered in `.work/context.yaml` with three fields:

| Field | Meaning |
| --- | --- |
| `owner` | The owning node. One piece of content has one owner |
| `status` | `draft`, `adopted` or `archived`. Defaults to adopted |
| `verified_at` | The date it was last checked |

The context directory groups entries as adopted, draft and archived. Draft and archived are collapsed by default. Each row shows its owner and verified date. Agents manage entries with `context_register` (workers register drafts only), `context_archive` (coordinator, only after a person agrees) and `context_health`; `brief_get` returns the open annotations on that node's documents, meaning those not yet turned into tasks. See [Context method](/en/context-method) for the practice.

## Blackboard

The blackboard is the live state of a channel. It has two columns:

- The left column is read-only: counts of running, waiting and queued work; tasks in progress; tasks waiting on a dependency; a coordination log (blockers, handoffs, decisions).
- The right column is **Needs you**.

Agents read and write the blackboard with `board_read`, `board_claim` and `board_post`. `board_claim` declares the paths an agent is about to change. When paths overlap, Align only warns. It **does not block**.

The blackboard holds short-term state only. Conclusions belong in context. Do not use the blackboard as a document.

## Needs you

Everything only you can decide is queued here:

| Kind | What you can do |
| --- | --- |
| Approval | Allow once, always allow, deny |
| Question | Pick an option, or write your own answer |
| Review | Read the changes, merge or send back |
| Blocker | Open the task, or ask the coordinator |

It sits on the right of the blackboard and shows only the current channel. On narrow windows it stacks above the blackboard. It is the only place on the blackboard page with action buttons.

## Apps

The "Apps" section of the sidebar holds three things:

- **Notes**: quick Markdown notes.
- **Memories**: experience cards that span projects.
- **Personal apps**: small tools you build yourself.

See [Notes and memories](/en/guides/notes-memories) and [Personal apps](/en/guides/personal-apps).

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
