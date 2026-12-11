# Context and annotations

## Register documents

The context page has two columns: a directory on the left and a preview on the right. It supports Markdown editing and whiteboards.

A document gets registered in one of two ways:

- By you, from the context page.
- By an agent, with `context_register`. **Workers can only register drafts.** Only the coordinator can register directly as adopted.

Each entry needs a path (a file that already exists in the repository), a title, a kind, an owner node and a status.

## Status

| Status | Meaning |
| --- | --- |
| Draft | Not yet aligned with a person. Documents agents generate start as drafts |
| Adopted | A person confirmed it; valid long-term |
| Archived | Leaves the directory and injection but stays readable. Never deleted |

Archiving is done by the coordinator, and only after you agree.

## Annotations

Annotations work on Markdown documents only.

1. Open a Markdown document.
2. Select text in the body, click **Add annotation**, and write your comment.
3. An annotation can be handed to an agent in one click.

Annotations are saved in `.work/annotations.yaml`. When an agent reads the brief with `brief_get`, it also gets the annotations on that node's documents that have not been turned into tasks yet.

## Health check

The `context_health` command checks for:

- Registered files that do not exist
- Owner nodes that do not exist
- Duplicate paths or titles
- A channel with more than 7 adopted documents
- Adopted documents not verified for more than 30 days

It is read-only. The agent proposes cleanups, and archiving happens only after you agree.

::: warning Current limit
The check does not run automatically when a node completes or weekly, and cleanup proposals do not enter "Needs you" by themselves. Ask an agent to run the check when you need it.
:::

For the full practice, see [Context method](/en/context-method).
