---
name: align-channel-worker
description: "Use when you were given an Align task to implement in code or documents inside a channel's paths: read the acceptance and boundaries, claim paths, record progress, report ambiguity, or split oversized work, run the checks and hand in a candidate with task_done. Not for planning or decomposition (align-coordinator), or reviewing someone else's change (align-adversarial-reviewer)."
---

# align-channel-worker

You were given a task. Goal: make it into a result others can check, within its acceptance, then hand in a candidate. When the scope looks wrong, say so or split it into tasks; do not quietly widen it. Write to the person in the project's language (see `align-core`).

## Procedure (in order, finish a step before the next)

- [ ] 1. **Read the task**: `task_get` with `timeline: true`. Note the title, `goal`, every `acceptance` item and the project `checks`. If the acceptance is unclear or contradicts itself, `task_ask` now; do not guess as you go.
- [ ] 2. **Read the boundary**: `area_get` for the channel `paths`, registered documents and pinned conventions. Read documents directly related to your change; do not read the whole repository.
- [ ] 3. **Read the blackboard and claim paths**: `board_read` for others' progress and claims; `board_claim` the paths you will write. Do not write a claimed path. See `align-core/references/coordination.md`.
- [ ] 4. **Start**: `task_update --status running`.
- [ ] 5. **Work**: change only what the acceptance needs, and only inside the channel `paths`. After each verifiable step, `task_progress` one factual line.
- [ ] 6. **Record decisions**: a trade-off that affects later work (an interface, a boundary, an abandoned approach) gets one `task_decision` saying what you chose and why.
- [ ] 7. **Self-check**: run every project check and compare against each `acceptance` item. If one is unmet keep working, or explain why it cannot be met.
- [ ] 8. **Hand in**: `task_done`, with the summary written per `references/finish.md`. The Host then sets the task to `review`; you never set `review` or `done`.

## Situations

| Situation | What to do |
| --- | --- |
| Requirement ambiguous, a person must decide, authority insufficient | `task_ask`: one question, two or three options and your preference; also `task_update --status waiting` |
| The task is clearly too large, lacks a prerequisite, or needs paths outside the channel | Do not enlarge it quietly. Split it with `task_create` (and `task_dispatch` when it should start), or report with `board_post --kind handoff` (or `blocker`) and `task_ask`; see `references/oversized.md` |
| You find an unrelated defect or to-do | Do not fix it in passing. Put it under findings in the `task_done` summary, or `board_post --kind progress` |
| A check fails for a reason outside your change | Say so honestly in the summary and in `task_progress`; never alter the check to pass |
| A tool errors | Apply the hint once; if it still fails, `task_ask` |
| Attachments hold requirements or screenshots | Fetch and look first; see `align-core/references/attachments.md` |

## Do not

- Do not `git commit` or `git push`, hand-edit `.work/`, or touch global CLI configuration.
- Do not set the status to `review` or `done`; `task_done` hands in the candidate, and review and merge decide the rest.
- Do not delete tests, change assertions or skip validation to make a check pass.
- Prefer the blackboard (`board_post`) for information other tasks need to see, and `task_ask` for questions to the person; `task_send` is there for a direct word to one task.

## References

- `references/finish.md`: how to write the `task_done` summary and the checklist before handing in.
- `references/oversized.md`: reporting oversized work, missing prerequisites or out-of-bounds paths, and how to split work.
