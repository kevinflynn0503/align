# FAQ and troubleshooting

## Install and launch

**macOS says it cannot verify the developer and will not open.**
The official installer from Releases is signed with a Developer ID and notarized by Apple, so it normally opens directly. If you still see the prompt, check that you downloaded `Align-mac-arm64.dmg` and that the file is intact. An app you build locally with `package:dir` is only ad-hoc signed and not notarized: in Applications, right-click Align, choose Open, and confirm once more. You only need to do it once.

**Is there an Intel Mac version?**
No. Only Apple Silicon (arm64) is built.

**In-app updates do not apply.**
In-app updates need Align to be in the Applications folder. Running it from the mounted DMG cannot update; drag it to Applications first.

**Is there a Windows version?**
Coming soon. The packaging config has an NSIS target, but nothing is released yet.

**`pnpm install` fails.**
Node must be 24.18.x and pnpm must be 11.17.0. Other versions are rejected. Run `corepack enable` first.

**Packaging or `pnpm dev` says Go is missing.**
The desktop app builds the Multica daemon (`multica`) from `third_party/multica`, which needs Go (the version in its `server/go.mod` is authoritative). `pnpm test` does not need Go.

## Agents

**Align does not show my CLI.**
1. Run `<binary> --version` in a terminal to confirm it works.
2. Make sure the binary is on PATH. A GUI app's PATH can differ from your terminal's.
3. Set the binary path by hand in Settings.
4. After installing, switch back to Align. It re-probes automatically.

**The CLI shows as signed out.**
Sign in the CLI's own way in a terminal (for example `claude auth login`, `codex login`, `opencode auth login`). Align never reads your password.

**It says the CLI version is too old.**
Upgrade the CLI and probe again.

**An agent never starts.**
- A task it depends on is not done.
- The parallel limit is reached: 4 per repository and 1 per agent by default. The rest wait in a queue.
- A timeout: a turn may idle 30 minutes by default, and a run may last 4 hours by default.

**An agent is stuck. What is it waiting for?**
Look at **Needs you**. Permission requests and agent questions are there, and it continues only after you answer.

**Can I use several agents at once?**
Yes. Different tasks can go to different agents.

## Work and merging

**Why can I not click merge?**
Merge is unavailable until all project checks (`checks`) pass. Read the check results, or send it back for the agent to fix.

**Does Align merge automatically?**
No. A person always confirms the merge.

**Two agents edited the same file. Now what?**
`board_claim` warns when paths overlap but does not block. You resolve overlapping changes at merge time. To avoid it, split tasks along path boundaries, or chain them with dependencies.

**One item in a proposal is wrong.**
A proposal card cannot be edited. Accept it and edit in the work tree, or keep talking and ask the coordinator to propose again.

**Can an agent commit code itself?**
No. Agents neither commit nor push. Align collects the worktree's changes into a candidate commit for you to review and merge.

**Can another model review the work?**
Yes. Dispatch the candidate by hand to an agent in the reviewer role. It is not triggered automatically yet.

## Context and apps

**Did an agent archive my document?**
Only the coordinator can archive, only after you agree, and files are never deleted. Expand the "Archived" group in the context directory to see them.

**I cannot select text to annotate.**
Annotations work on Markdown documents only.

**A personal app call fails with PERMISSION_DENIED.**
The manifest lacks that permission. Add it to `permissions` in `align-app.json`; see [Building apps and plugins](/en/plugins#permissions).

**I imported a DSH plugin and nothing shows.**
Only single-entry client-side plugins are supported, and backend hooks do not run. Read the import warning; see [Import DSH plugins](/en/guides/dsh-import).

**Can agents use the tools an app declares?**
Not yet. Tools are declarations only.

## Where is my data

| Data | Location |
| --- | --- |
| Work, context, decisions, notes, annotations | `.work/` in the project repository |
| Run records, blackboard, global memories, personal-app source | `~/.align/` |
| Each task's worktree | Managed by Align and reclaimed after merge |

Runtime state and personal data are never written into the project repository.
