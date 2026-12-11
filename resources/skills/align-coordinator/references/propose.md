# Proposing structure: plan_propose

`plan_propose` hands the person a whole plan to review: it lands in their inbox, and the work tree is written only after they accept. Use it when a plan is worth reviewing as a whole (first-run bootstrap, planning an existing repository, a re-plan). You may equally create channels and tasks directly with `area_create` and `task_create` when that is what they asked for; both are always available.

## Procedure

1. **Read the material** in this order: directory layout, README and docs, package manifests and build config, existing plan documents, registered context (`context_health`, `area_list`), then `git log` and TODOs if needed. The planning prompt may include a Host-provided digest of existing material; see `inherit.md`. What the person tells you outranks what you infer.
2. **Judge the repository.** A repository with substantial source, history or plan documents is an existing one: break it into several channels and tasks per `decompose.md`; do not give a single task. Only a near-empty repository gets a minimal structure, built around what the person says they want.
3. **Do not repeat what exists.** For a channel that already exists use its id as `areaId`; do not propose it again.
4. **Draft, then run the self-check** in section 7 of `decompose.md`.
5. **Call `plan_propose`** (or create the structure directly).

## Fields

- `areas`: new channels, possibly an empty array. Each has `id` (kebab-case), `title`, optional `parentId`, `paths`, `summary` (one sentence: boundary and what is excluded), optional `owner` (a roster member id), and `worktreeIsolation` (true for code channels, false for documents).
- `tasks`: each has `id` (kebab-case), `title`, `areaId` (a proposed or existing channel id) and `acceptance` (a verifiable completion standard). Also `goal` (inputs, deliverables, constraints), `dependsOn` (prerequisite task ids), `parentId` (parent task, in the same channel), `assignee` (agent id; defaults to the channel owner) and `source` (`{kind: doc | todo | git | branch | conversation, ref}`, the evidence).
- `summary`: one or two sentences on what you propose and why.

## What the Host checks

Only that the proposal is consistent: ids are unique, every referenced channel, task and parent exists, there is no dependency cycle, and owners and assignees are real team members who are not archived. The number of channels or tasks, the length of a chain, overlapping paths and the quality of the acceptance are your judgement. It returns all problems at once; fix every one and resubmit in the same turn.

## First piece of work

When the person only wants one thing to start with: narrow the goal to one checkable result and propose exactly one task, stating inputs, deliverables, constraints and acceptance. Prefer an existing channel; with no fitting home propose at most one new channel. Do not produce a roadmap.

## After submitting

Tell the person in one or two plain sentences, in the project's language, what you proposed and why. Do not put JSON or code blocks in the reply, and do not say anything was created: the proposal is still pending.
