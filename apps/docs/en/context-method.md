# Context method

Complex projects rarely fail for lack of information. They fail because information rots: tasks nobody closes, three documents about one thing, a temporary conclusion treated as final.

Align uses three ledgers to prevent that. Each ledger holds one kind of thing.

## The three ledgers

| Ledger | Holds | Rules |
| --- | --- | --- |
| Work tree | Things: what to do, who is doing it, how far along | Work without a node does not exist. Every node has an owner, a status and acceptance criteria. Close it when done |
| Context | Knowledge: definitions, designs, architecture, decisions that must align with people | One owner document per topic; edit the original, do not create new versions. Decisions are append-only. Keep candidate designs apart from what is settled |
| Blackboard | Now: who is running, which paths are claimed, what is stuck | Short-term state only; it may expire. Conclusions go into context. Never use the blackboard as a document |

When you meet a piece of information, ask which ledger it belongs to:

```mermaid
flowchart TD
  A[A piece of information] --> B{Is it work to do?}
  B -->|Yes| C[Work tree: create a node]
  B -->|No| D{Will it still matter in a few days?}
  D -->|Yes| E[Context: register a doc or append a decision]
  D -->|No| F[Blackboard: post it, it will expire]
```

## Document lifecycle

`Draft → Adopted → Archived`

1. **Draft**: Markdown, HTML and plans that agents generate start as drafts and stay in the run directory, outside the repository.
2. **Adopted**: only what a person confirmed and needs long-term alignment enters `.work/`, attached to a channel or node.
3. **Archived**: when a node closes, the drafts under it are either merged into the owner document or archived. Archiving is not deleting; the file stays readable.

## Five practices

1. **One owner per topic.** Before writing a document, find the existing owner document and edit it. Do not create `v2` or `final` copies.
2. **Keep temporary output in the run directory.** Register only what must align with people, and register it as a draft first.
3. **Append decisions only.** Record decisions in `.work/decisions/<node>.md`. Do not edit old ones; to change a decision, append a new one.
4. **At most 7 adopted documents per channel.** More than that means it is time to merge or archive.
5. **Read the health check monthly.** Look at duplicates, missing files, over-budget channels and documents not verified for 30 days.

## Agent tools

| Tool | Who | Purpose |
| --- | --- | --- |
| `context_register` | Workers (drafts only), coordinator | Register a document |
| `context_archive` | Coordinator, only after a person agrees | Archive; never deletes |
| `context_health` | Anyone, read-only | Health check |
| `brief_get` | Coordinator | Read shared understanding; also returns annotations not yet turned into tasks |

## Running the health check

Ask an agent to run `context_health`. It reports:

- Registered files that do not exist
- Owner nodes that do not exist
- Duplicate paths or titles
- A channel with more than 7 adopted documents
- Adopted documents not verified for more than 30 days

The agent proposes the cleanup, and archiving happens only after you agree. Align never deletes automatically.

## What exists today

| Capability | Status |
| --- | --- |
| `owner`, `status`, `verified_at` in `context.yaml`, grouped display in the directory | Implemented |
| `task_decision` appends to `decisions/<node>.md` | Implemented |
| `context_register` (workers: drafts only), `context_archive`, `context_health` | Implemented |
| Skill text: find the owner document first, no copies | Implemented (text protocol) |
| Over-budget channels enter Needs you automatically | Coming soon |
| Automatic health check when a node completes and weekly | Coming soon |
| Cleanup proposals enter Needs you automatically | Coming soon |
| Archived documents leave run injection | Coming soon |
| A command to update `verified_at` | Coming soon |
