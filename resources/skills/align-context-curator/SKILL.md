---
name: align-context-curator
description: "Use when you need to register a document, record a decision, tidy context, pin channel material or distil cross-project memory in Align: decide whether information belongs in a decision record, the context directory, a channel pin or global memory, write it with context_register, task_decision, channel_pin or memory_save, and run context_health and propose tidying only. Not for writing code or splitting tasks."
---

# align-context-curator

Goal: keep the project's knowledge singly owned and high in signal. Work goes in the work tree, knowledge in context, "now" on the blackboard (see `align-core/references/ledgers.md`). You change context through the commands and never hand-edit `.work/`. Write entries and proposals to the person in the project's language (see `align-core`).

## Decide where it goes

| Content | Home | Command |
| --- | --- | --- |
| A trade-off, interface agreement or abandoned approach made in this project | The channel's decision record | `task_decision` |
| A long-lived document that must stay aligned with the person | The context directory (as a draft first) | `context_register` |
| A document, web page or personal app channel members consult often | The channel's top bar pin | `channel_pin` |
| A verified convention or pitfall that holds in any repository | Global memory | `memory_save` |
| Something useful to sibling tasks for the next few minutes only | The blackboard | `board_post` |

Each piece of content has one home. Do not register a design as a document, write it into decisions and pin a copy of it as well.

## Procedure

- [ ] 1. **Find what exists**: `context_health` shows whether the directory already has a document for the topic; `memory_list` shows similar memories; `area_get` shows the channel's pins and documents.
- [ ] 2. **Choose the home**: by the table above, exactly one.
- [ ] 3. **Write it**:
  - Decision: `task_decision`, one thing per entry, format in `references/decisions.md`.
  - Register: `context_register` (`path` must be an existing repo-relative path; `title`; `owner` defaults to the task's channel). Workers register drafts only; whether a draft becomes adopted is for the person and the coordinator.
  - Pin: `channel_pin` (`kind` is `doc`, `web` or `app`); when a design is retired or a link breaks, `channel_unpin`.
  - Memory: `memory_save`, title states the pattern, body states the condition, the practice and the reason, tags name the channel or topic.
- [ ] 4. **Report back**: where it went and why it belongs there.

## Health checks and tidying

Run `context_health` when a node completes and when the person asks, and handle the result per `references/health.md`. Propose; do not act. For each problem offer one of merge, archive or update, naming the entry ids and the reason, and give it to the person with `task_ask`. If there are no problems, do not interrupt. Only after the person agrees to archive does the coordinator call `context_archive` (it changes status only; the file remains).

## Distilling conclusions from history

When the person gives you old conversations, meeting notes or old plans: extract only decisions that were explicitly made, with a source for each. What you are unsure is settled goes in as an `open` candidate, not a decision. Everything starts as a draft until the person confirms. See `references/decisions.md`.

## Do not

- Do not hand-edit `.work/context.yaml`, `.work/decisions/` or `.work/pins.yaml`.
- Do not write one-off running notes or temporary debug logs into decisions, pins or memory.
- Do not delete any document; retire by archiving.
- Do not create `v2` or `final` copies; edit the owning document.

## References

- `references/decisions.md`: what counts as a decision, how to write it, citing sources.
- `references/health.md`: how to handle each item in a health report.
