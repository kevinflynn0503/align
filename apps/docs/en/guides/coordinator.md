# Coordinator chat and proposals

The coordinator (named Ada by default) is the one entry point you talk to. You state a goal, it plans, you confirm.

## State a goal

1. Open the chat on the channel page or from the project coordinator entry.
2. Describe a goal. In the input, `@` references files, tasks, documents, feedback and personal apps. You can also paste an image from the clipboard.
3. The coordinator first analyzes the repository and channel context **read-only**, then gives a proposal.

## The proposal card

A proposal contains:

- The nodes to create, with their hierarchy
- Acceptance criteria for each
- Dependencies

You have two choices:

| Action | Result |
| --- | --- |
| Accept and write | Written to `.work/nodes.yaml` |
| Ignore | Nothing changes |

::: warning Current limit
A proposal card can only be accepted or ignored. It cannot be edited in the card. To change it, accept and edit in the work tree, or keep talking and ask for a new proposal.
:::

## When it dispatches

While you are only discussing or asking, the coordinator reasons but does not dispatch. It dispatches when you clearly ask for work to be done. You can also press run yourself; see [Dispatch and worktrees](/en/guides/dispatch).

## Shared understanding

The coordinator keeps a "shared understanding" in four sections: goal, boundaries, current, open.

- After every message from you, it rewrites "current".
- A section you wrote yourself is yours; it does not rewrite it.

## Reports

The coordinator uses `report` to tell you where things stand: progress, quality, drift or a blocker. Reports land in **Needs you** and do not interrupt you.
