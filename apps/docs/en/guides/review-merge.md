# Review and merge

## Review

When a run ends, the task goes to review and shows under "Review" in **Needs you**.

1. Open the task and read the diff.
2. Read the check results. When checks fail, the merge button is disabled.
3. Read the agent's summary: what changed, how it was verified, what risks remain.

## Merge or send back

| Action | Result |
| --- | --- |
| Merge | Brings the worktree's commits into the target branch, using the `mergeStrategy` |
| Send back | Write a reason. The agent continues on the same branch |

**A person always confirms the merge.** There is no auto-merge.

After a merge, the worktree is reclaimed automatically. If cleanup did not finish, the UI says the code is merged but cleanup is not complete, and you can review and clean up merged workspaces in settings.

## Decision records

During a run, agents record decisions worth remembering with `task_decision`. The Host appends them to `.work/decisions/<node>.md`. The file is append-only.

## Cross-model review

You can have another model review: dispatch the candidate by hand to an agent in the reviewer role. It follows a zero-assumed-trust protocol and audits against acceptance criteria, security boundaries and test evidence.

::: warning Current limit
Cross-model review is not triggered automatically. You dispatch it by hand.
:::

## What the candidate commit leaves out

The candidate commit does not contain `.work/`. The Host manages `.work/`, and a direct edit by an agent is refused.
