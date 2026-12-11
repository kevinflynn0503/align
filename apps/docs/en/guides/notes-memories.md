# Notes and memories

Both are in the "Apps" section of the sidebar, with direct entries.

## Notes

Quick notes, saved in the project's `.work/notes/`.

- A directory on the left, Markdown editing on the right, written in place.
- You can paste images directly.
- You can import web pages and PDFs with "Import web page" and "Import PDF".
- A note can be referenced as context or pinned to a channel.

## Memories

A memory is a cross-project experience card, such as "API idempotency key rules". They are saved outside the repository in `~/.align/memories.yaml`.

- Cards show in a waterfall, each with `#channel` tags.
- Click a card to open the editor.
- Search titles and content from the top.
- Agents can save experience with `memory_save` and read it with `memory_list`.
- Relevant memories are injected into the run prompt under "Team and channel memories".

## Note or memory

| | Note | Memory |
| --- | --- | --- |
| Scope | Current project | All projects |
| Location | `.work/notes/` | `~/.align/memories.yaml` |
| Content | Working material | Reusable constraints, habits, conventions |
| Enters the repository | Yes | No |

Do not put conclusions that need team alignment in a note. Register them as context documents.
