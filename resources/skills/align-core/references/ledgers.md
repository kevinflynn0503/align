# The three ledgers: where information goes

| Ledger | Answers | Holds | Written with |
| --- | --- | --- | --- |
| Work (work tree) | What is to be done, how far along | Channels, tasks, acceptance, dependencies, status | `task_*` and `area_*` (coordinator); `task_update`, `task_progress` (workers) |
| Knowledge (context) | Why it is this way, what is settled | Design documents, decisions, shared understanding | `context_register` (draft), `task_decision`, `brief_update` (coordinator) |
| Now (blackboard) | Who is doing what at this moment | Claimed paths, blockers, handoffs | `board_post`, `board_claim` |

To decide where a piece of information goes:

1. Will anyone need it in a week? Yes: knowledge. No: blackboard or task timeline.
2. Does it describe something to be done? Yes: work. Make it a task or an acceptance item.
3. Does it only matter to sibling tasks running now? Yes: blackboard.

Each piece of content has exactly one home. Before writing a document, use `context_health` to find the document that already owns the topic and edit it in place. Never create `v2` or `final` copies.
