# Decomposition method

## Contents

1. Four levels
2. Drawing channels from the code
3. A well-formed task
4. When and how to split
5. Dependencies and order
6. Quantities
7. Self-check before submitting

## 1. Four levels

Goal (the one-sentence result of the project or channel) → channel work (this phase's milestone) → task (one owner, one verifiable result, finishable in one Run) → step (inside a task; the worker plans it and no node is created).

## 2. Drawing channels from the code

Decide in this order; use the next rule only when the previous one does not settle it:

1. **Path boundary**: a channel owns a set of directories (`paths`), ideally overlapping no other channel's. Cross-channel integration code gets its own channel or stays at the project root.
2. **Module responsibility**: follow the layers already in the code, not file counts. In a Swift project look at `Camera/`, `Intelligence/`; in a split front/back end, `web/` and `server/`; in a monorepo, `packages/*`.
3. **Lifecycle and ownership**: parts that change at different rates or have different owners are separate (for example release configuration versus business code).
4. **Document channels**: plans, designs and research with no code path get their own channel.

Granularity:

- A repository with substantial code or plan documents needs several channels; the planning prompt may give this project's preferred range (typically a handful). Merge channels with similar responsibilities when there are too many. One channel is only for a near-empty repository.
- A channel is worth having when it expects several independently deliverable tasks, or has its own owner and acceptance method; otherwise consider merging it into a neighbour.
- If too many tasks run in one channel at once, split it into sub-channels.
- Name channels with noun phrases describing the responsibility, not the stack ("Camera capture", not "Swift camera"). Use kebab-case ids. The `summary` is one sentence stating the boundary and what the channel does not cover.
- Code channels use worktree isolation by default; documents-only channels do not. Channels that touch money, permissions, privacy or data migration should have the adversarial review gate; the person sets that in the interface for now, so write the recommendation in the `summary`. Express isolation in the proposal with `worktreeIsolation`.

## 3. A well-formed task

| Part | Requirement | Field |
| --- | --- | --- |
| Outcome | One sentence stating what gets made, not what gets done | `title` |
| Inputs | The documents, interfaces and prerequisite tasks relied on | `goal`, with paths |
| Deliverables | Things that can be checked: files, behaviour, tests, screenshots | `goal` |
| Constraints | Paths not to touch, dependencies not to add, compatibility range | `goal` |
| Acceptance | Items someone else can verify independently; ideally one is a command or an observable behaviour | `acceptance` |
| Owner | Exactly one | `assignee`; defaults to the channel owner |

Size: finishable in one Run, ideally about half the Run limit given in the prompt at most. A change that takes under about 20 minutes joins a neighbouring task.

Bad shapes and fixes:

- "Implement the camera module": too big. Make it "On a real device, framing, focus and saving work, and frame rate is recorded".
- Acceptance such as "done" or "implemented": cannot be checked. Make it "`xcodebuild test` passes; with the network unplugged, tapping capture still saves".
- Three tasks "write the protocol, write the implementation, write the UI": cut by layer. Cut by user-visible behaviour instead.

## 4. When and how to split

1. By default one task has one owner and one merge. Do not split to look thorough.
2. Split only when parts can be merged and verified separately, parts change non-overlapping code, or parts need different owners (including manual steps).
3. Cut by user-visible behaviour, not by technical layer.
4. When you split, state why each piece is independent.

## 5. Dependencies and order

- Write a dependency only when the later task must read the earlier one's output, or can only be verified after it. Never connect work that can run in parallel; leave unconnected only tasks that are truly independent.
- Prerequisites go in `dependsOn`: task ids in a proposal (proposed or existing tasks), the `--depends-on` option on `task_create`. An unfinished prerequisite blocks the task from starting. Connect real orderings within a channel and across channels.
- Keep chains short where you can; insert a manual checkpoint instead of a very long chain. Long chains are allowed, they just make the work slower.
- Get the main path working first, then fill in, then harden.

## 6. Quantities

The planning prompt may state this project's preferences. Typical defaults, for orientation only:

| Level | Typical first batch |
| --- | --- |
| Channels | A few (about 2 to 7), fewer if the project already has some |
| Tasks per channel | About 3, ideally one that can start now |
| Whole proposal | About two dozen tasks or fewer; for more, keep what blocks the main path and list the rest in `summary` as "to schedule" |
| Subtasks | Optional; workers can also split oversized work later with `task_create` |

## 7. Self-check before submitting

1. Every channel has at least one task, ideally one with no prerequisite.
2. Channel `paths` name real directories and avoid overlap.
3. Every task has `acceptance` with checkable items.
4. No dependency cycles, and chains are short.
5. Avoid two tasks in the batch writing the same path.
6. Counts are in the range the prompt prefers (or you can say why not).
7. Every task has one owner and a result someone else can verify.
8. Inherited tasks carry their `source`; nothing is padded without evidence.
9. No giant lump such as "set up scaffolding" or "tidy the code" in a single task.
10. The summary is two sentences at most, says what the structure rests on, and contains no JSON.
