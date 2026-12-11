import type { TimelineEvent, Task } from "@align/contracts";
import { effectiveAssignment, hostText } from "@align/contracts";

import {
  CommandError,
  defineCommand,
  num,
  required,
  type Command,
  type CommandContext,
} from "../registry.js";

/**
 * `task send` / `task wait` (docs/product/32 §8.1), open to every run. The
 * task timeline is the mailbox, a send both records the message and wakes the target's owner, and
 * a wait blocks until the target reaches its next stop point. The addressable
 * unit is a task — never a session and never an Agent.
 */

/** Default block for a wait, mirroring the 30-minute park of `task ask`. */
const DEFAULT_TIMEOUT_MS = 25 * 60_000;

const now = () => new Date().toISOString();

/** Where a waiter is allowed to wake up: the other side is not mid-thought. */
type Stop = "inbox" | "status" | "run";

function stopKind(event: TimelineEvent): Stop | null {
  if (event.kind === "inbox") return "inbox";
  if (event.kind !== "status" || event.outcome === "running") return null;
  return event.outcome === "waiting_human" ? "status" : "run";
}

function firstStop(events: readonly TimelineEvent[]): Stop | null {
  for (const event of events) {
    const kind = stopKind(event);
    if (kind) return kind;
  }
  return null;
}

async function target(ctx: CommandContext, id: string): Promise<Task> {
  const text = hostText(ctx.language);
  const task = (await ctx.deps.host.tasks()).find((t) => t.id === id);
  if (!task)
    throw new CommandError("unknown_task", text.errors.unknownTask(id), text.hints.unknownCommand);
  return task;
}

function latestSummary(ctx: CommandContext, taskId: string): string | null {
  const runs = [...ctx.deps.store.runs.values()]
    .filter((r) => r.taskId === taskId)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return runs[0]?.summary ?? null;
}

interface WaitResult {
  readonly stop: Stop | null;
  readonly timedOut?: true;
  readonly since: number;
  readonly seq: number;
  readonly events: readonly TimelineEvent[];
  readonly summary: string | null;
}

/**
 * Block until the task's timeline grows a stop point past `since`. A Run that
 * simply reaches a terminal outcome counts too: a chat Run — which is what a
 * `send` to an idle task starts — ends without writing a `status` event.
 */
async function waitForStop(
  ctx: CommandContext,
  taskId: string,
  since: number | undefined,
  timeoutMs: number,
): Promise<WaitResult> {
  const { store } = ctx.deps;
  const ended = () =>
    new Set(
      [...store.runs.values()]
        .filter(
          (r) => r.taskId === taskId && r.outcome !== "running" && r.outcome !== "waiting_human",
        )
        .map((r) => r.id),
    );
  const before = await ctx.deps.host.taskTimeline(taskId);
  const endedBefore = ended();
  const start = Math.max(0, Math.min(since ?? before.length, before.length));
  const newlyEnded = () => [...ended()].some((id) => !endedBefore.has(id));
  const settle = async (timedOut: boolean): Promise<WaitResult> => {
    const timeline = await ctx.deps.host.taskTimeline(taskId);
    const events = timeline.slice(start);
    const stop = firstStop(events) ?? (newlyEnded() ? "run" : null);
    return {
      stop,
      ...(stop ? {} : timedOut ? { timedOut: true as const } : {}),
      since: start,
      seq: timeline.length,
      events,
      summary: latestSummary(ctx, taskId),
    };
  };
  if (firstStop(before.slice(start))) return settle(false);

  let wake: ((timedOut: boolean) => void) | null = null;
  const offEvent = store.onEvent((runId, event) => {
    if (store.runs.get(runId)?.taskId !== taskId) return;
    if (stopKind(event)) wake?.(false);
  });
  const offChange = store.subscribe((change) => {
    if (change.collection === "runs" && newlyEnded()) wake?.(false);
  });
  const timer = setTimeout(() => wake?.(true), timeoutMs);
  timer.unref?.();
  try {
    return await settle(
      await new Promise<boolean>((resolve) => {
        wake = (timedOut) => {
          wake = null;
          resolve(timedOut);
        };
      }),
    );
  } finally {
    clearTimeout(timer);
    offEvent();
    offChange();
  }
}

const taskSend = defineCommand({
  name: "task.send",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const taskId = required(text, taskSend.descriptor, args, "taskId");
    const body = required(text, taskSend.descriptor, args, "text");
    const task = await target(ctx, taskId);
    if (ctx.runId) {
      const rejection = ctx.deps.bridge.guardSend(ctx.runId);
      if (rejection) throw rejection;
    }

    const from = ctx.taskId
      ? ((await ctx.deps.host.tasks()).find((t) => t.id === ctx.taskId)?.title ?? ctx.taskId)
      : ctx.agentName;
    const message = text.events.noteFrom(ctx.agentName, from, body);
    // The note is the sender's, so it is written here with the sender's role;
    // `say` is told so and only delivers it (32 §8.1, 33 §7 E3).
    const record = (runId: string) =>
      ctx.deps.store.push(runId, { kind: "message", at: now(), role: "agent", text: message });

    const live = [...ctx.deps.store.runs.values()]
      .filter(
        (r) => r.taskId === taskId && (r.outcome === "running" || r.outcome === "waiting_human"),
      )
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    let runId: string | null = null;
    let inbox: string | null = null;
    if (live) {
      record(live.id);
      await ctx.deps.host.say({ runId: live.id, recorded: true }, message);
      runId = live.id;
    } else {
      const owner = effectiveAssignment(
        task,
        await ctx.deps.host.areas(),
        await ctx.deps.host.agents(),
      );
      if (owner && owner.kind !== "person") {
        // No Run to attach to yet: the wake starts one, and the message is
        // recorded on it so the target's timeline holds the mail either way.
        const run = await ctx.deps.host.say({ agentId: owner.id, taskId, recorded: true }, message);
        record(run.id);
        runId = run.id;
      } else {
        // Nobody owns the target: the wake becomes an `assign` item for a
        // person instead of being lost (32 §8.1 rule 1).
        inbox = (await ctx.deps.host.askAssign?.(taskId)) ?? null;
        if (ctx.runId)
          ctx.deps.store.push(ctx.runId, {
            kind: "progress",
            at: now(),
            text: text.events.noteUndelivered(taskId, body),
          });
      }
    }
    const delivered = runId !== null;
    const since = (await ctx.deps.host.taskTimeline(taskId)).length;
    if (ctx.runId) ctx.deps.bridge.recordSend(ctx.runId);
    if (!args.wait || !delivered)
      return { ok: true, delivered, runId, ...(inbox ? { inbox } : {}) };
    const waited = await waitForStop(
      ctx,
      taskId,
      since,
      (num(args.timeout) ?? 0) * 1000 || DEFAULT_TIMEOUT_MS,
    );
    return { ok: true, delivered, runId, ...waited };
  },
});

const taskWait = defineCommand({
  name: "task.wait",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const taskId = required(text, taskWait.descriptor, args, "taskId");
    await target(ctx, taskId);
    return waitForStop(
      ctx,
      taskId,
      num(args.since),
      (num(args.timeout) ?? 0) * 1000 || DEFAULT_TIMEOUT_MS,
    );
  },
});

export const sendCommands: readonly Command[] = [taskSend, taskWait];
