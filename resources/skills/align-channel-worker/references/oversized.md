# Oversized work, missing prerequisites, out-of-bounds paths

## Two good ways to handle it

- **Split it yourself.** You know best how big the task really is. Create the follow-up or prerequisite tasks with `task_create` (put them in the right channel, set `dependsOn` where one needs the other's output, give each its own acceptance), and `task_dispatch` the ones that can start. Say in `task_progress` what you created and why.
- **Report it.** When the split is a judgement call for the coordinator or the person, report it as described below and let them decide.

Either way, do not quietly widen your own change.

## What counts as oversized

- Midway you find the acceptance needs more change than one Run can do.
- The acceptance touches paths outside the channel `paths`.
- You need another task's output before you can continue.
- Part of it needs a person (device, account, approval).

## How to report

1. Leave the finished, verified part in the work tree. Do not revert it.
2. `board_post --kind handoff` (use `blocker` for a missing prerequisite or a change of owner). Write the `summary` in the project's language, in this shape:

```
Task <id> is too large: <one-line reason>
Done: <the verified part>
Suggested split: 1. <outcome> acceptance: <...>; 2. <outcome> acceptance: <...>
Why each is independent: <do the paths overlap, can each be verified alone>
```

3. `task_ask` so the coordinator or the person decides: shrink this task to what is done, or wait for the split. State your preference.
4. Until answered, `task_update --status waiting` and do not widen the change.

## On completion

If the decision is to shrink and hand in, say in the `task_done` summary which acceptance items are not covered, so follow-up tasks can be created from it.
