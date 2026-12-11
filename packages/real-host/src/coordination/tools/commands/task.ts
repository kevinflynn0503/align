import {
  agentAssignee,
  commandUsage,
  type BoardPostInput,
  type ExecutionAssignee,
} from "@align/contracts";
import type { Task, TaskPatch } from "@align/contracts";
import { contextFilesFor, dependencyCycle, effectiveAssignment, hostText } from "@align/contracts";

import {
  CommandError,
  defineCommand,
  list,
  num,
  optionalStr,
  recorded,
  required,
  str,
  type Command,
  type CommandContext,
} from "../registry.js";

/**
 * The `task` family of docs/product/32 §7.2, minus `send` / `wait` (they live
 * in `send.ts`). Every run may read, create, change and dispatch any task —
 * and each of those writes goes on the Run's timeline with an undo (§8.2), which is what `recorded` does.
 */

const now = () => new Date().toISOString();

/** The one file every task write lands in. */
const TASKS = [".work/nodes.yaml"];

/** The task a command is about: the named one, or the caller's own. */
async function subject(ctx: CommandContext, id: unknown): Promise<Task> {
  const text = hostText(ctx.language);
  const wanted = optionalStr(id) ?? ctx.taskId;
  if (!wanted) throw new CommandError("no_task", text.errors.noTaskForRun, text.hints.noTaskForRun);
  const task = (await ctx.deps.host.tasks()).find((t) => t.id === wanted);
  if (!task)
    throw new CommandError(
      "unknown_task",
      text.errors.unknownTask(wanted),
      text.hints.unknownCommand,
    );
  return task;
}

const taskGet = defineCommand({
  name: "task.get",
  async handler(ctx, args) {
    const task = await subject(ctx, args.id);
    const areas = await ctx.deps.host.areas();
    const context: { path: string; content: string }[] = [];
    for (const path of contextFilesFor(areas, task.areaId)) {
      const content = await ctx.deps.host.readFile(path).catch(() => "");
      if (content.trim()) context.push({ path, content });
    }
    const out: Record<string, unknown> = {
      task,
      area: areas.find((a) => a.id === task.areaId) ?? null,
      context,
      checks: ctx.project?.checks ?? [],
      agent: ctx.agentName,
    };
    if (args.timeline) {
      const events = await ctx.deps.host.taskTimeline(task.id);
      const since = num(args.since) ?? 0;
      out.timeline = events.slice(Math.max(0, since));
      out.seq = events.length;
    }
    return out;
  },
});

const taskProgress = defineCommand({
  name: "task.progress",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    if (!ctx.runId)
      throw new CommandError("no_run", text.errors.runInactive, text.hints.notConnected);
    const at = now();
    const body = str(args.text);
    ctx.deps.store.push(ctx.runId, { kind: "progress", at, text: body });
    ctx.deps.store.push(ctx.runId, {
      kind: "message",
      at,
      role: "agent",
      text: body,
      writebackSource: "mcp",
    });
    return { ok: true };
  },
});

const taskAsk = defineCommand({
  name: "task.ask",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    if (!ctx.runId)
      throw new CommandError("no_run", text.errors.runInactive, text.hints.notConnected);
    // Both spellings reach here: the CLI sends `--question`, the compatibility MCP tools `title`.
    const title =
      optionalStr(args.question) ?? optionalStr(args.title) ?? text.events.askDefaultTitle;
    const body = str(args.body);
    ctx.deps.store.push(ctx.runId, {
      kind: "message",
      at: now(),
      role: "agent",
      text: [title, body].filter(Boolean).join("\n"),
      writebackSource: "mcp",
    });
    return ctx.deps.bridge.ask({
      runId: ctx.runId,
      title,
      body,
      options: list(args.option ?? args.options),
      language: ctx.language,
      taskId: ctx.taskId,
      agentId: ctx.agentId ?? "",
    });
  },
});

const VALID_STATUSES = new Set<Task["status"]>(["todo", "running", "waiting", "review", "done"]);

async function postTaskHandoff(
  ctx: CommandContext,
  task: Task | null,
  rawSummary: string,
): Promise<void> {
  const clean = rawSummary.replace(/\s+/g, " ").trim();
  const label = task ? `${task.id}「${task.title}」` : (ctx.taskId ?? "");
  const body = label && clean ? `${label}: ${clean}` : clean || label || "Task completed";
  const summary = body.length > 300 ? `${body.slice(0, 299)}…` : body;
  const run = ctx.runId ? ctx.deps.store.runs.get(ctx.runId) : undefined;
  const channelId = task?.areaId || run?.channelId || "";
  const entry: BoardPostInput = {
    scopeType: channelId ? "channel" : "project",
    scopeId: channelId || ctx.project?.id || "root",
    kind: "handoff",
    summary,
    authorAgentId: ctx.agentId,
    authorRunId: ctx.runId,
    taskId: task?.id ?? ctx.taskId,
    refs: task ? [task.id] : ctx.taskId ? [ctx.taskId] : [],
  };
  try {
    if (ctx.deps.host.postBoardEntry) await ctx.deps.host.postBoardEntry(entry);
    else ctx.deps.store.postBoardEntry(entry);
  } catch {
    // Blackboard writeback is best-effort for stubbed stores without an open database.
  }
}

const taskDone = defineCommand({
  name: "task.done",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    if (!ctx.runId)
      throw new CommandError("no_run", text.errors.runInactive, text.hints.notConnected);
    const summary = str(args.summary);
    ctx.deps.bridge.declareSummary(ctx.runId, summary);
    ctx.deps.store.push(ctx.runId, {
      kind: "message",
      at: now(),
      role: "agent",
      text: summary,
      writebackSource: "mcp",
    });
    const task = ctx.taskId
      ? ((await ctx.deps.host.tasks().catch(() => [])).find((t) => t.id === ctx.taskId) ?? null)
      : null;
    await postTaskHandoff(ctx, task, summary);
    return { ok: true };
  },
});

const taskList = defineCommand({
  name: "task.list",
  async handler(ctx, args) {
    const area = optionalStr(args.area);
    const status = optionalStr(args.status);
    const assignee = optionalStr(args.assignee);
    const areas = await ctx.deps.host.areas();
    const agents = await ctx.deps.host.agents();
    const awaitedTasks = await ctx.deps.host.tasks();
    const tasks = awaitedTasks.filter(
      (t) =>
        (!area || t.areaId === area) &&
        (!status || t.status === status) &&
        (!assignee || effectiveAssignment(t, areas, agents)?.id === assignee),
    );
    return {
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        areaId: t.areaId,
        parentId: t.parentId,
        status: t.status,
        dependsOn: t.dependsOn ?? [],
        assignee: effectiveAssignment(t, areas, agents),
      })),
    };
  },
});

/** `--dependsOn` arrives as `depends-on` from a hand-built MCP call; accept both spellings. */
function dependsOnArg(args: Record<string, unknown>): string[] | undefined {
  const raw = args.dependsOn ?? args["depends-on"];
  if (raw === undefined) return undefined;
  return [
    ...new Set(
      list(raw)
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
}

/** Prerequisites must exist, must not be the task itself and must not close a loop. */
function checkDependsOn(
  ctx: CommandContext,
  tasks: readonly Task[],
  taskId: string | null,
  dependsOn: readonly string[],
): void {
  const known = new Set(tasks.map((t) => t.id));
  const missing = dependsOn.filter((id) => !known.has(id));
  if (missing.length)
    throw new CommandError(
      "bad_args",
      ctx.language === "en"
        ? `Unknown prerequisite task: ${missing.join(", ")}.`
        : `前置任务不存在：${missing.join("、")}。`,
      ctx.language === "en"
        ? "Use ids from task_list; create the prerequisite first."
        : "用 task_list 里的 id；前置任务要先建好。",
    );
  if (!taskId) return;
  const edges = new Map(tasks.map((t) => [t.id, t.dependsOn ?? []] as const));
  edges.set(taskId, dependsOn);
  const loop = dependencyCycle(edges);
  if (loop)
    throw new CommandError(
      "bad_args",
      ctx.language === "en"
        ? `These prerequisites would make a loop: ${loop.join(" → ")}.`
        : `这些前置会形成循环：${loop.join(" → ")}。`,
      ctx.language === "en" ? "Drop one of the prerequisites." : "去掉其中一条前置。",
    );
}

const taskCreate = defineCommand({
  name: "task.create",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const areaId = required(text, taskCreate.descriptor, args, "area");
    const parentId = optionalStr(args.parent) ?? null;
    const dependsOn = dependsOnArg(args);
    const [areas, tasks] = await Promise.all([ctx.deps.host.areas(), ctx.deps.host.tasks()]);
    if (!areas.some((a) => a.id === areaId))
      throw new CommandError(
        "unknown_area",
        text.errors.unknownArea(areaId),
        ctx.language === "en" ? "Use an id from area_list." : "用 area_list 里的节点 id。",
      );
    if (dependsOn) checkDependsOn(ctx, tasks, null, dependsOn);
    const input = {
      title: required(text, taskCreate.descriptor, args, "title"),
      areaId,
      acceptance: str(args.acceptance),
      ...(args.goal !== undefined ? { goal: str(args.goal) } : {}),
      parentId,
      assignee: agentAssignee(optionalStr(args.assignee)),
      ...(dependsOn ? { dependsOn } : {}),
    };
    const task = await recorded(
      ctx,
      { kind: "task.create", paths: TASKS },
      () => ctx.deps.host.createTask(input),
      (created) => text.events.taskCreated(created.id, created.title),
    );
    return { task };
  },
});

const taskUpdate = defineCommand({
  name: "task.update",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const id = required(text, taskUpdate.descriptor, args, "id");
    const status = args.status !== undefined ? str(args.status).trim() : undefined;
    if (status !== undefined && !VALID_STATUSES.has(status as Task["status"])) {
      throw new CommandError(
        "bad_args",
        ctx.language === "en"
          ? `Invalid task status: ${status} (expected todo | running | waiting | review | done)`
          : `无效的任务状态：${status}（仅支持 todo | running | waiting | review | done）`,
        commandUsage(taskUpdate.descriptor),
      );
    }
    const dependsOn = dependsOnArg(args);
    // Completion is not the agent's to declare: `task_done` hands the candidate to review,
    // and the Host sets done after the person has reviewed and merged it.
    if (ctx.runId && (status === "done" || status === "review"))
      throw new CommandError(
        "use_task_done",
        ctx.language === "en"
          ? `A task cannot be set to ${status} through task_update: completion goes through task_done, and the Host sets done after review and merge.`
          : `不能通过 task_update 把任务标为 ${status}：完成走 task_done 交出候选，审查与合并后由 Host 置为 done。`,
        ctx.language === "en"
          ? 'Call task_done (CLI: align task done --summary "...").'
          : '请调用 task_done（CLI：align task done --summary "…"）。',
      );
    if (dependsOn) checkDependsOn(ctx, await ctx.deps.host.tasks(), id, dependsOn);
    const patch: TaskPatch = {
      ...(status !== undefined ? { status: status as Task["status"] } : {}),
      ...(optionalStr(args.title) ? { title: optionalStr(args.title)! } : {}),
      ...(args.acceptance !== undefined ? { acceptance: str(args.acceptance) } : {}),
      ...(args.goal !== undefined ? { goal: str(args.goal) } : {}),
      ...(optionalStr(args.area) ? { areaId: optionalStr(args.area)! } : {}),
      ...(args.assignee !== undefined
        ? { assignee: agentAssignee(optionalStr(args.assignee)) }
        : {}),
      ...(dependsOn ? { dependsOn } : {}),
    };
    const task = await recorded(
      ctx,
      { kind: "task.update", paths: TASKS },
      () => ctx.deps.host.updateTask(id, patch),
      (updated) => text.events.taskUpdated(updated.id, updated.title),
    );
    if (patch.status === "done") {
      const summary = optionalStr(args.goal) ?? task.result?.summary ?? task.title;
      await postTaskHandoff(ctx, task, summary);
    }
    return { task };
  },
});

const taskDispatch = defineCommand({
  name: "task.dispatch",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const id = required(text, taskDispatch.descriptor, args, "id");
    const agent = optionalStr(args.agent);
    const target: ExecutionAssignee | undefined = agent ? { kind: "agent", id: agent } : undefined;
    const roster = await ctx.deps.host.agents();
    const owner = effectiveAssignment(await subject(ctx, id), await ctx.deps.host.areas(), roster);
    // Nobody to run it: a person is asked who should, and no Run starts.
    if (!target && !owner) {
      const inbox = await ctx.deps.host.askAssign?.(id);
      if (inbox) return { dispatched: false, inbox };
    }
    const run = await recorded(
      ctx,
      { kind: "task.dispatch", paths: TASKS },
      () => ctx.deps.host.dispatch(id, target),
      (started) =>
        text.events.taskDispatched(
          started.taskId,
          roster.find((a) => a.id === started.agentId)?.name ?? started.agentId,
        ),
    );
    return { runId: run.id, taskId: run.taskId, agentId: run.agentId };
  },
});

export const taskCommands: readonly Command[] = [
  taskGet,
  taskProgress,
  taskAsk,
  taskDone,
  taskList,
  taskCreate,
  taskUpdate,
  taskDispatch,
];
