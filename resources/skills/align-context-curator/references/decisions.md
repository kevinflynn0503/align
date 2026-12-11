# Recording decisions

## What counts as a decision

Record it only if all three hold: 1. there were two or more workable options and you chose one; 2. someone later is likely to want to choose again; 3. the choice affects other code, tasks or channels.

Not decisions: implementation details, one-off fixes, "what was done" (that is progress), facts with no choice behind them.

## How to write one

One thing per entry, at most three sentences, in the project's language:

```
Chosen: <the decision>
Why: <the grounds, one sentence>
Rejected: <the abandoned option and why; omit if none>
```

Example: "Chosen: pre-capture buffer is a ring queue holding 2 seconds. Why: memory is bounded and fetching the latest N frames is O(1). Rejected: a disk-backed queue, latency too high."

Call `task_decision`. It records into the decision file of the task's channel by default; never write the file yourself. Mention it in the `task_done` summary too.

## Conflict with an existing decision

Read the channel's decision file first and confirm nothing contradicts it. If something does, do not overwrite it quietly: `task_ask` the person which one holds, then record the new one and write "Supersedes: <key point of the old decision>" in it.

## From historical material

- Cite a source on every entry: the document and section, or the date and gist of the conversation.
- Record only what was clearly settled. "Maybe" and "considering" belong in open questions, which the coordinator writes into the `open` section with `brief_update`.
- Never execute a decision from history as if settled. Have the person confirm it first.
