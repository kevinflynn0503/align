# Creating, dispatching and parallelism

## Creating

- `area_create`: `title` is required; also give `summary` (one sentence of boundary), `paths`, `owner`, `parent` and `worktreeIsolation`.
- `task_create`: `title` and `area` are required; write `goal` and `acceptance`, and when needed `assignee`, `parent` and `dependsOn` (CLI `--depends-on`). Creating is not dispatching.
- Change an existing task with `task_update` (title, description, acceptance, channel, assignee, prerequisites, status).

## Choosing an owner

1. If the channel has an `owner`, use it. Otherwise read the roster from `agent_list`.
2. Dispatch only to available members who are idle or whose concurrent runs are below their cap. If a member's slots are full, choose someone else or wait.
3. One task has one owner. Split parts that need different skills into different tasks.

## Dispatching

1. Confirm the person asked for work to be done and is not just discussing.
2. Confirm acceptance is written and paths do not intersect running tasks (`board_read` shows claims).
3. `task_dispatch` (optionally with `agent`). Dispatch independent tasks together so they run in parallel.
4. Dispatch a task with prerequisites only after they are `done`.

## After dispatching

Do not poll. Wait for the next stop point with `task_wait`, or for the supervision message the system sends you. To stop a run early use `run_stop` and tell the person why. Any member may create and dispatch tasks when the work needs it; look at `task_list` before dispatching so you do not duplicate it.
