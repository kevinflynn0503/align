# Dispatch and worktrees

Dispatch means asking an agent to start a task.

## How to dispatch

| Way | Notes |
| --- | --- |
| Manual | Press the run button on a task, or dispatch a whole node in a batch |
| Coordinator | When you ask for work, the coordinator calls `task_dispatch` |

There is no automatic dispatch yet. A task whose dependencies are not done does not start.

## What happens in a run

```mermaid
sequenceDiagram
  participant You
  participant Host as Align Host
  participant A as Agent CLI
  You->>Host: Dispatch a task
  Host->>Host: Create worktree, branch agent/task
  Host->>Host: Run setup commands
  Host->>A: Start CLI with skills and align MCP
  A->>Host: task_get reads the brief
  A->>Host: board_claim / task_progress
  A-->>You: Permission request / task_ask in Needs you
  A->>Host: task_done
  Host->>Host: Collect candidate commit, run checks
  Host-->>You: Task goes to review
```

1. **Worktree**: one isolated git worktree per task, on branch `agent/<task>`. Code-writing tasks work this way by default, and the worktree is reclaimed after merge.
2. **Setup**: runs the project's prepare commands (for example installing dependencies).
3. **Injection**: role skills and the `align` MCP reach the CLI through the run directory and environment variables.
4. **Execution**: the agent reads the brief and acceptance criteria and reports as it goes.
5. **Wrap-up**: a candidate commit is created (without `.work/`), the target branch is synced, and project checks run.

Agents do not commit or push themselves.

## Parallel limits

| Limit | Default | Where to change |
| --- | --- | --- |
| Concurrent runs per repository | 4 | `maxParallelRuns` in `.work/project.yaml` |
| Concurrent runs per agent | 1 | `maxConcurrent` on the agent profile |

Tasks over the limit wait in a queue. They are not lost.

## Common project.yaml settings

| Key | Meaning |
| --- | --- |
| `checks` | Project check commands. The agent may declare done only after all pass |
| `setup` | Prepare commands run after the worktree is created |
| `baseBranch` | Target branch |
| `mergeStrategy` | `ff`, `merge` or `squash` |
| `maxParallelRuns` | Per-repository parallel limit, default 4 |
| `turnIdleTimeoutMin` | How long a turn may be idle before timing out, default 30 minutes |
| `runMaxHours` | Longest a run may last, default 4 hours |
| `defaultProvider` | Default CLI |
| `coordinatorId` | Agent id of the coordinator |

## Permissions

Each agent profile has a permission mode. Names differ per CLI; Align groups them into four classes: read-only, ask before write, accept edits, full access. For ACP CLIs the modes come from the CLI in the session.

When an agent asks for permission, the request appears in **Needs you**. You choose allow once, always allow or deny.
