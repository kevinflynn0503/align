import type {
  Agent,
  Area,
  HostText,
  Language,
  OnboardingBootstrapIntent,
  ProposalItem,
  ProposalSource,
  ProposalTask,
  Run,
  Task,
  TreeProposal,
  WorkAssignee,
} from "@align/contracts";
import { dependencyCycle, goalWithSource, onboardingFirstWorkValid } from "@align/contracts";
import { createHash, randomUUID } from "node:crypto";
import { type CoreDeps, now } from "../work/deps.js";

/** What `plan.propose` hands the Host, as the agent sent it. */
export interface ProposalInput {
  readonly areas: unknown;
  readonly tasks: unknown;
  readonly summary?: string | undefined;
}

/** What a proposal is checked against: the ids and team that already exist. */
export interface ProposalRequest {
  readonly intent: OnboardingBootstrapIntent;
  /** Nodes that already exist; a task may hang under one of them. */
  readonly owners: readonly Pick<Area, "id" | "parentId" | "paths">[];
  /** Tasks that already exist; a proposed task may depend on or hang under one of them. */
  readonly tasks?: readonly Pick<Task, "id" | "dependsOn">[];
  /** The team: an owner or assignee must be one of them. Absent = not checked. */
  readonly agents?: readonly Pick<Agent, "id" | "archived">[];
}

/** A proposal the agent must fix before it is accepted; the message goes back to the agent. */
export class ProposalRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProposalRejected";
  }
}

type Say = (zh: string, en: string) => string;

/** The sentences a rejected proposal says; each one names the offending id and what to change. */
const ID = (id: string) => `「${id}」`;

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const trimmed = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(trimmed).filter(Boolean) : [];

const SOURCE_KINDS = ["doc", "todo", "git", "branch", "conversation"] as const;
/**
 * The candidate a planning turn submitted through `plan.propose`: validated
 * against the request it answers, then returned as the Inbox item a person
 * accepts or dismisses. Only `acceptProposal` writes the work tree. Every
 * problem is collected and sent back in one message, so the agent fixes the
 * proposal once instead of finding the rules one rejection at a time.
 */
export function proposalItem(
  run: Pick<Run, "id" | "agentId">,
  input: ProposalInput,
  request: ProposalRequest,
  text: HostText,
  language: Language,
): ProposalItem {
  const say: Say = (zh, en) => (language === "en" ? en : zh);
  if (!Array.isArray(input.areas) || !Array.isArray(input.tasks))
    throw new ProposalRejected(
      say("areas 与 tasks 都必须是数组。", "areas and tasks must both be arrays."),
    );
  if (!input.areas.length && !input.tasks.length)
    throw new ProposalRejected(
      say("提案里没有任何节点或任务。", "The proposal has no nodes and no tasks."),
    );
  const existingAreas = request.owners as readonly Pick<Area, "id" | "parentId" | "paths">[];
  const existingTasks = request.tasks ?? [];
  const agents = request.agents
    ? new Set(request.agents.filter((a) => !a.archived).map((a) => a.id))
    : null;
  const problems: string[] = [];
  const problem = (zh: string, en: string) => problems.push(say(zh, en));

  const seen = new Set<string>();
  const unique = (id: string): string => {
    if (seen.has(id)) problem(`id${ID(id)}重复。`, `The id "${id}" is used twice.`);
    seen.add(id);
    return id;
  };
  const agentOrNull = (value: unknown, where: string): WorkAssignee | null => {
    const id = trimmed(value);
    if (!id) return null;
    if (agents && !agents.has(id))
      problem(
        `${where} 的负责人「${id}」不是小队里的可用成员；用 agent_list 里的 id，或者不写。`,
        `${where} names owner "${id}", who is not an available team member; use an id from agent_list or leave it out.`,
      );
    return { kind: "agent", id };
  };

  const areas = input.areas.map((value, index) => {
    const r = record(value);
    const id = trimmed(r.id),
      title = trimmed(r.title);
    if (!id || !title) {
      problem(
        `areas[${index}] 需要非空的 id 与 title。`,
        `areas[${index}] needs a non-empty id and title.`,
      );
      return null;
    }
    // Accepting writes the node as proposed: an existing one would lose its own owner and paths.
    if (existingAreas.some((a) => a.id === id) || existingTasks.some((t) => t.id === id))
      problem(
        `节点${ID(id)}已经存在，不能再提议；请换一个 id，或把任务直接挂到它下面。`,
        `Node "${id}" already exists and cannot be proposed again; use another id, or put the tasks under it.`,
      );
    unique(id);
    const isolation = r.worktreeIsolation;
    return {
      id,
      title,
      parentId: trimmed(r.parentId) || null,
      owner: agentOrNull(r.owner, `areas[${index}]「${id}」`),
      paths: strings(r.paths),
      summary: trimmed(r.summary),
      docs: strings(r.docs),
      ...(typeof isolation === "boolean" ? { policy: { worktreeIsolation: isolation } } : {}),
    } satisfies Omit<Area, "dir">;
  });
  const proposedAreas = areas.filter((a): a is NonNullable<typeof a> => a !== null);
  const areaIds = new Set([...existingAreas.map((a) => a.id), ...proposedAreas.map((a) => a.id)]);

  const rawTasks = input.tasks.map((value, index) => {
    const r = record(value);
    const title = trimmed(r.title),
      areaId = trimmed(r.areaId);
    if (!title || !areaId) {
      problem(
        `tasks[${index}] 需要非空的 title 与 areaId。`,
        `tasks[${index}] needs a non-empty title and areaId.`,
      );
      return null;
    }
    const id = unique(trimmed(r.id) || randomUUID());
    if (!areaIds.has(areaId))
      problem(
        `任务${ID(id)}的 areaId${ID(areaId)}既不是提议的节点，也不是已有节点。`,
        `Task "${id}" names areaId "${areaId}", which is neither a proposed nor an existing node.`,
      );
    const source = record(r.source);
    let parsedSource: ProposalSource | undefined;
    if (r.source !== undefined && r.source !== null) {
      const kind = trimmed(source.kind),
        ref = trimmed(source.ref);
      if (!(SOURCE_KINDS as readonly string[]).includes(kind) || !ref)
        problem(
          `任务${ID(id)}的 source 要写成 {kind: ${SOURCE_KINDS.join(" | ")}, ref}，ref 是文件行、提交、分支或会话 id。`,
          `Task "${id}": source must be {kind: ${SOURCE_KINDS.join(" | ")}, ref}, where ref is a file line, commit, branch or session id.`,
        );
      else parsedSource = { kind: kind as ProposalSource["kind"], ref: ref.slice(0, 200) };
    }
    const goal = trimmed(r.goal);
    return {
      id,
      title,
      areaId,
      parentId: trimmed(r.parentId) || null,
      acceptance: trimmed(r.acceptance),
      ...(goal ? { goal } : {}),
      ...(Array.isArray(r.dependsOn) ? { dependsOn: [...new Set(strings(r.dependsOn))] } : {}),
      assignee: agentOrNull(r.assignee, `任务${ID(id)}`),
      ...(parsedSource ? { source: parsedSource } : {}),
    } satisfies ProposalTask;
  });
  const tasks = rawTasks.filter((t): t is NonNullable<typeof t> => t !== null);
  const proposedTaskIds = new Set(tasks.map((t) => t.id));
  const taskKnown = new Set([...existingTasks.map((t) => t.id), ...proposedTaskIds]);

  // ── graph rules ─────────────────────────────────────────────────────────
  for (const a of proposedAreas)
    if (a.parentId && !areaIds.has(a.parentId))
      problem(
        `节点${ID(a.id)}的 parentId${ID(a.parentId)}不存在。`,
        `Node "${a.id}" has parentId "${a.parentId}", which does not exist.`,
      );
  for (const t of tasks) {
    for (const dep of t.dependsOn ?? []) {
      if (dep === t.id) problem(`任务${ID(t.id)}依赖自己。`, `Task "${t.id}" depends on itself.`);
      else if (!taskKnown.has(dep))
        problem(
          `任务${ID(t.id)}的 dependsOn 里的「${dep}」不是提议的任务，也不是已有任务。`,
          `Task "${t.id}" depends on "${dep}", which is neither a proposed nor an existing task.`,
        );
    }
    if (t.parentId) {
      const parent = tasks.find((p) => p.id === t.parentId);
      const existing = existingTasks.find((p) => p.id === t.parentId);
      if (!parent && !existing)
        problem(
          `任务${ID(t.id)}的 parentId${ID(t.parentId)}不是提议的任务，也不是已有任务。`,
          `Task "${t.id}" has parentId "${t.parentId}", which is neither a proposed nor an existing task.`,
        );
      else if (parent && parent.areaId !== t.areaId)
        problem(
          `子任务${ID(t.id)}必须和父任务${ID(parent.id)}在同一个节点里。`,
          `Subtask "${t.id}" must be in the same node as its parent "${parent.id}".`,
        );
    }
  }
  const edges = new Map<string, readonly string[]>();
  for (const t of existingTasks) edges.set(t.id, t.dependsOn ?? []);
  for (const t of tasks)
    edges.set(
      t.id,
      (t.dependsOn ?? []).filter((d) => d !== t.id && taskKnown.has(d)),
    );
  const loop = dependencyCycle(edges);
  if (loop)
    problem(
      `依赖形成了环：${loop.join(" → ")}。去掉其中一条依赖。`,
      `Dependencies form a cycle: ${loop.join(" → ")}. Remove one of them.`,
    );

  const proposal: TreeProposal = { areas: proposedAreas, tasks };
  if (
    !problems.length &&
    request.intent === "first_work" &&
    !onboardingFirstWorkValid(proposal, request.owners)
  )
    problem(
      "第一件工作只能是一个带标题和验收标准的任务，挂在已有节点上（或最多一个新节点下）。",
      "The first piece of work must be exactly one task with a title and acceptance criteria, under an existing node (or at most one new node).",
    );
  if (problems.length)
    throw new ProposalRejected(
      say(
        `提案没有通过检查，共 ${problems.length} 处要改：\n`,
        `The proposal did not pass the checks; ${problems.length} thing${problems.length === 1 ? "" : "s"} to change:\n`,
      ) + problems.map((p) => `- ${p}`).join("\n"),
    );
  return {
    id: randomUUID(),
    kind: "proposal",
    runId: run.id,
    taskId: null,
    agentId: run.agentId,
    createdAt: now(),
    title: text.events.proposalTitle,
    body: trimmed(input.summary).slice(0, 400) || text.events.proposalBody,
    proposal,
  };
}

/**
 * A person accepted the proposed tree: every node becomes a `.work` node
 * (parents before children, so `parentId` always names something that
 * exists) and every task a task node under its node. A task whose node the
 * proposal did not define, and the project does not have, is left out.
 */
export async function acceptProposal(
  deps: CoreDeps,
  inboxItemId: string,
  proposal: TreeProposal,
  onAccepted?: (receipt: { runId: string; areaIds: string[]; taskIds: string[] }) => Promise<void>,
  intent: OnboardingBootstrapIntent = "project_plan",
): Promise<{ runId: string; areaIds: string[]; taskIds: string[] }> {
  const item = deps.store.inbox.get(inboxItemId);
  if (!item || item.kind !== "proposal" || !item.runId)
    throw new Error("Proposal is no longer available; refresh before accepting");
  let areaIds: string[] = [],
    taskIds: string[] = [];
  if (intent === "first_work") {
    ({ areaIds, taskIds } = await deps.files.acceptFirstWork(inboxItemId, proposal));
  } else {
    const known = new Set((await deps.files.readAreas()).map((a) => a.id));
    const pending: Omit<Area, "dir">[] = [...proposal.areas];
    // Parents first: a node whose parent is not saved yet waits for the next pass.
    while (pending.length) {
      const ready = pending.filter((a) => !a.parentId || known.has(a.parentId));
      for (const a of ready.length ? ready : pending) {
        const { id, title, parentId, owner, paths, summary, docs, policy } = a;
        await deps.files.saveArea({
          id,
          title,
          parentId: ready.length ? parentId : null,
          owner,
          paths,
          summary,
          docs: docs ?? [],
          ...(policy ? { policy } : {}),
        });
        known.add(id);
        areaIds.push(id);
        pending.splice(pending.indexOf(a), 1);
      }
    }
    // Tasks go in parent-first and prerequisite-first: the graph is checked as a whole when it is written.
    const realId = (id: string) =>
      `proposal-${createHash("sha256").update(`${inboxItemId}\0${id}`).digest("hex").slice(0, 24)}`;
    const placed = proposal.tasks.filter((t) => known.has(t.areaId));
    const proposed = new Set(placed.map((t) => t.id));
    const existingIds = new Set((await deps.files.readTasks()).map((t) => t.id));
    const mapped = (id: string): string | null =>
      proposed.has(id) ? realId(id) : existingIds.has(id) ? id : null;
    const queue = [...placed];
    const written = new Set<string>();
    const language = deps.project().language;
    while (queue.length) {
      const ready = queue.filter((t) =>
        [t.parentId, ...(t.dependsOn ?? [])].every(
          (id) => !id || !proposed.has(id) || written.has(id),
        ),
      );
      for (const t of ready.length ? ready : queue) {
        const parentId = t.parentId ? mapped(t.parentId) : null;
        const dependsOn = (t.dependsOn ?? []).map(mapped).filter((id): id is string => id !== null);
        const created = await deps.files.ensureTask(realId(t.id), {
          title: t.title,
          areaId: t.areaId,
          parentId,
          acceptance: t.acceptance ?? "",
          ...(t.goal || t.source ? { goal: goalWithSource(t.goal ?? "", t.source, language) } : {}),
          ...(dependsOn.length ? { dependsOn } : {}),
          assignee: t.assignee ?? null,
        });
        written.add(t.id);
        taskIds.push(created.id);
        queue.splice(queue.indexOf(t), 1);
      }
    }
  }
  const receipt = { runId: item.runId, areaIds, taskIds };
  await onAccepted?.(receipt);
  deps.store.inbox.delete(inboxItemId);
  deps.emit({ collection: "areas" });
  deps.emit({ collection: "tasks" });
  deps.store.emit("inbox", [inboxItemId]);
  return receipt;
}
