import type { HostText, Project, QuestionItem, TimelineEvent } from "@align/contracts";
import { hostText } from "@align/contracts";
import { randomUUID } from "node:crypto";

import type { RunStore } from "../../work/run-store.js";

/**
 * The two per-Run watchdogs of docs/product/32 §4.5, plus the repo-level
 * concurrency limit they share a settings block with.
 *
 * - Turn inactivity: a turn that streams nothing for `turnIdleTimeoutMin`
 *   raises a `question` Inbox item ("stuck?") with two options; "stop" ends
 *   the Run, "wait" re-arms the timer. The Run itself keeps running.
 * - Run wall clock: a Run older than `runMaxHours` is cancelled and fails.
 *
 * Timers never keep the process alive and are cleared when the turn or Run
 * ends. Tests shorten them through `ALIGN_TURN_IDLE_MS` / `ALIGN_RUN_MAX_MS`.
 */

export interface Limits {
  readonly idleMinutes: number;
  readonly idleMs: number;
  readonly maxHours: number;
  readonly maxMs: number;
  readonly maxParallelRuns: number;
}

const DEFAULT_IDLE_MIN = 30;
const DEFAULT_MAX_HOURS = 4;
const DEFAULT_PARALLEL = 4;

/** Project settings, read defensively because the `Project` type may not carry them yet. */
export function limitsOf(project: Project): Limits {
  const p = project as {
    turnIdleTimeoutMin?: number;
    runMaxHours?: number;
    maxParallelRuns?: number;
  };
  const idleMinutes = positive(p.turnIdleTimeoutMin) ?? DEFAULT_IDLE_MIN;
  const maxHours = positive(p.runMaxHours) ?? DEFAULT_MAX_HOURS;
  return {
    idleMinutes,
    idleMs: positive(Number(process.env.ALIGN_TURN_IDLE_MS)) ?? idleMinutes * 60_000,
    maxHours,
    maxMs: positive(Number(process.env.ALIGN_RUN_MAX_MS)) ?? maxHours * 3_600_000,
    maxParallelRuns: Math.max(1, Math.floor(positive(p.maxParallelRuns) ?? DEFAULT_PARALLEL)),
  };
}

function positive(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

export interface WatchdogDeps {
  readonly store: RunStore;
  readonly limits: () => Limits;
  readonly text: () => HostText;
  /** The person chose "stop" on the stuck question. */
  readonly onStop: (runId: string) => Promise<void>;
  /** The Run outlived its wall clock. */
  readonly onTimeout: (runId: string) => Promise<void>;
}

const now = () => new Date().toISOString();

export class Watchdogs {
  readonly #idle = new Map<string, NodeJS.Timeout>();
  readonly #wall = new Map<string, NodeJS.Timeout>();
  /** Stuck questions waiting for an answer: item id → run id. */
  readonly #asked = new Map<string, string>();
  readonly #off: () => void;

  constructor(private readonly deps: WatchdogDeps) {
    this.#off = deps.store.onEvent((runId, event) => this.#onEvent(runId, event));
  }

  /** Arms the wall clock; called once when a Run's first turn actually starts. */
  startRun(runId: string): void {
    this.#clear(this.#wall, runId);
    const timer = setTimeout(() => void this.deps.onTimeout(runId), this.deps.limits().maxMs);
    timer.unref();
    this.#wall.set(runId, timer);
  }

  startTurn(runId: string): void {
    this.#arm(runId);
  }

  /** Something arrived from the session: the turn is alive. */
  touch(runId: string): void {
    if (this.#idle.has(runId)) this.#arm(runId);
  }

  endTurn(runId: string): void {
    this.#clear(this.#idle, runId);
  }

  endRun(runId: string): void {
    this.#clear(this.#idle, runId);
    this.#clear(this.#wall, runId);
    for (const [itemId, id] of this.#asked) {
      if (id !== runId) continue;
      this.#asked.delete(itemId);
      // The question is moot once the Run is over; take it off the person's list.
      if (this.deps.store.inbox.delete(itemId)) this.deps.store.emit("inbox", [itemId]);
    }
  }

  close(): void {
    for (const runId of [...this.#idle.keys()]) this.#clear(this.#idle, runId);
    for (const runId of [...this.#wall.keys()]) this.#clear(this.#wall, runId);
    this.#asked.clear();
    this.#off();
  }

  #arm(runId: string): void {
    this.#clear(this.#idle, runId);
    const timer = setTimeout(() => this.#stalled(runId), this.deps.limits().idleMs);
    timer.unref();
    this.#idle.set(runId, timer);
  }

  #clear(map: Map<string, NodeJS.Timeout>, runId: string): void {
    const timer = map.get(runId);
    if (timer) clearTimeout(timer);
    map.delete(runId);
  }

  #stalled(runId: string): void {
    this.#idle.delete(runId);
    const { store } = this.deps;
    const run = store.runs.get(runId);
    if (!run || (run.outcome !== "running" && run.outcome !== "waiting_human")) return;
    // A parked `task ask` is the Agent waiting for a person, not a stall.
    if (run.outcome === "waiting_human" || [...this.#asked.values()].includes(runId)) return;
    const text = this.deps.text().events;
    const minutes = this.deps.limits().idleMinutes;
    const item: QuestionItem = {
      id: randomUUID(),
      kind: "question",
      runId,
      taskId: run.taskId || null,
      agentId: run.agentId,
      createdAt: now(),
      title: text.stalledTitle,
      body: text.stalledBody(minutes),
      options: [text.stalledStop, text.stalledWait(minutes)],
    };
    this.#asked.set(item.id, runId);
    store.inbox.set(item.id, item);
    store.emit("inbox", [item.id]);
    store.push(runId, { kind: "inbox", at: now(), item });
  }

  #onEvent(runId: string, event: TimelineEvent): void {
    if (event.kind !== "inbox_resolved") return;
    const asked = this.#asked.get(event.itemId);
    if (!asked || asked !== runId) return;
    this.#asked.delete(event.itemId);
    if (isStop(event.answer)) void this.deps.onStop(runId);
    else if (this.deps.store.runs.get(runId)?.outcome === "running") this.#arm(runId);
  }
}

/** "停止" / "Stop" in either language, however the person typed it. */
function isStop(answer: string): boolean {
  const given = answer.trim().toLowerCase();
  return (["zh", "en"] as const).some(
    (lang) => hostText(lang).events.stalledStop.toLowerCase() === given,
  );
}
