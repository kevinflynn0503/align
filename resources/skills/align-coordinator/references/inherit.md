# Inheriting existing material

Goal: turn unfinished work already present in the repository into tasks, rather than imagining it from scratch.

## Sources and how far to trust them

A planning request may include a digest of existing material that the Host collected without modifying anything (git history, unmerged branches, TODO and FIXME comments, and, if the person chose them, summaries of local Claude Code and Codex conversations), with suspected secrets removed. It appears under a heading about existing material in the prompt. Use it as leads, not facts, and verify before relying on it. Do not read the CLI history directories yourself.

| Source | How to read | Trust |
| --- | --- | --- |
| Phases and open items in plan or design documents | Read the relevant section directly | High; name the section |
| TODO, FIXME, empty implementations, missing tests | Digest, then search inside the channel `paths` to confirm | Medium; confirm it still holds |
| Recent commits and unmerged branches | Digest, or `git log` for direction, not detail | Medium |
| Local CLI conversations | Digest only | Low; leads only, treat as drafts first |

## Rules

1. Give every inherited task a `source`: `{kind: doc | todo | git | branch | conversation, ref}`, where `ref` is the document section, file and line, commit, branch name or session id. The Host keeps it in the task body so the evidence outlives the proposal.
2. Create no task without evidence. Fewer is better than padded.
3. Conclusions from history are drafts. Register them with `context_register` as drafts or as a candidate `task_decision`; they count as settled only after the person confirms.
4. Work already finished gets no task; mention it as done in your summary.
5. If you cannot find something, say so and ask the person for material. Do not invent a plausible task.
