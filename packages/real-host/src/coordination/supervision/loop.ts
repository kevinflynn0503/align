import type {
  Agent,
  BoardEntry,
  Run,
  Task,
  TimelineEvent,
  UnderstandingSection,
} from "@align/contracts";

import type { RunStore } from "../../work/run-store.js";
import {
  type SupervisionDeliveryPlan,
  type SupervisionDeliveryReceipt,
  type SupervisionSnapshots,
} from "./snapshot.js";
import { describeSupervision } from "./message.js";

/*
 * The front desk's eyes (36 §4, §7): every child Run's stop point — done,
 * failed, waiting for a person, interrupted, or silent for too long — becomes
 * a supervision turn on the supervisor Agent, not a notification to the
 * person.
 *
 * Quiescence Join anti-context-explosion upward reporting:
 * - Urgent stop points (`failed`, `waiting_human`, `interrupted`) and
 *   blackboard `blocker` entries bypass wait immediately (0 delay).
 * - Routine `done` task completions while sibling non-supervisor task Runs are
 *   still `running` or `queued` are held in an unread digest buffer (0 wake)
 *   until either (a) all active/queued child task Runs reach quiescence (0
 *   active/queued -> coalesce debounce -> single Summary-Only Digest <= 1500
 *   chars), or (b) anti-starvation fallback (>= 5 unread completions AND
 *   >= 10 min since last wake).
 */

export interface SupervisionDeps {
  readonly store: RunStore;
  readonly supervisorId: () => string | null;
  readonly agents: () => Promise<readonly Agent[]>;
  readonly tasks: () => Promise<readonly Task[]>;
  readonly language: () => "zh" | "en";
  /** Deliver one supervision message to the supervisor (a turn, or a steer into its live turn). */
  readonly wake: (supervisorId: string, text: string) => Promise<void>;
  readonly snapshots?: SupervisionSnapshots;
  readonly wakeDelivery?: (
    supervisorId: string,
    plan: SupervisionDeliveryPlan,
  ) => Promise<SupervisionDeliveryReceipt>;
  readonly readDelivery?: (deliveryId: string) => Promise<SupervisionDeliveryReceipt | null>;
  /** Milliseconds a child may stay silent before the supervisor is told; 0 disables. */
  readonly silentAfterMs?: number;
  /** How long to gather stop points before one wake; keeps a burst to one turn. */
  readonly coalesceMs?: number;
  /** Minimum unread completions for anti-starvation flush while peers remain active (default 5). */
  readonly starvationCount?: number;
  /** Minimum ms since last wake for anti-starvation flush (default 10 min). */
  readonly starvationAfterMs?: number;
  /** Hard character cap for Summary-Only Digest wakes (default 1500). */
  readonly digestMaxChars?: number;
  /** Clock seam for deterministic testing; defaults to Date.now. */
  readonly now?: () => number;
}

// "stopped" is the person's own decision: it does not wake the supervisor.
const STOPS = new Set(["done", "failed", "waiting_human", "interrupted"]);
/** Back-off after the supervisor's own turns fail in a row (its CLI missing, logged out, …). */
const FAILURE_BACKOFF_MS = 60_000;
const FAILURE_BACKOFF_MAX_MS = 30 * 60_000;
const URGENT_STOPS = new Set(["failed", "waiting_human", "interrupted"]);
const DEFAULT_STARVATION_COUNT = 5;
const DEFAULT_STARVATION_AFTER_MS = 10 * 60_000;
const DEFAULT_DIGEST_MAX_CHARS = 1500;
const PER_ITEM_SUMMARY_MAX = 160;

type Trigger =
  | { kind: "stop"; run: Run; task: Task | undefined; outcome: string; summary: string | null }
  | { kind: "silent"; run: Run; task: Task | undefined; minutes: number }
  | { kind: "readback"; run?: Run; task: Task }
  | { kind: "understanding"; areaId: string | null; section: UnderstandingSection; text: string }
  | { kind: "blocker"; entry: BoardEntry };

interface DigestItem {
  readonly runId: string;
  readonly taskId: string;
  readonly title: string;
  readonly agentId: string;
  readonly summary: string;
  readonly inputRevision: string;
}

const SECTION_ZH: Record<UnderstandingSection, string> = {
  goal: "目标",
  boundaries: "边界与约束",
  current: "当前理解",
  open: "未决问题",
};

function cleanOneLine(raw: string, maxChars: number): string {
  const firstMeaningful = raw
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ");
  const collapsed = firstMeaningful.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxChars) return collapsed;
  return `${collapsed.slice(0, Math.max(0, maxChars - 1))}…`;
}

export function formatSupervisionDigest(
  items: readonly DigestItem[],
  lang: "zh" | "en",
  maxChars = DEFAULT_DIGEST_MAX_CHARS,
  peersStillActive = false,
): string {
  const header =
    lang === "en"
      ? peersStillActive
        ? `[supervision digest] ${items.length} task(s) completed (other tasks still active):`
        : `[supervision digest] ${items.length} parallel task(s) reached quiescence:`
      : peersStillActive
        ? `【监督汇总】已完成 ${items.length} 项任务（仍有并行任务运行中）：`
        : `【监督汇总】本轮并行任务已全部静默完成（共 ${items.length} 项）：`;
  const lines: string[] = [header];
  let used = header.length;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const label = item.taskId
      ? `${item.taskId}「${cleanOneLine(item.title, 48)}」`
      : item.runId.slice(0, 8);
    const shortSummary = cleanOneLine(item.summary, PER_ITEM_SUMMARY_MAX);
    const line = shortSummary
      ? `- ${label} (${item.agentId}): ${shortSummary}`
      : `- ${label} (${item.agentId}): ${lang === "en" ? "done" : "已完成"}`;
    const remaining = items.length - i;
    const overflowReserve =
      remaining > 1
        ? (lang === "en" ? `\n... (+${remaining} more)` : `\n……（其余 ${remaining} 项已省略）`)
            .length
        : 0;
    if (used + 1 + line.length + overflowReserve > maxChars) {
      const tail = lang === "en" ? `... (+${remaining} more)` : `……（其余 ${remaining} 项已省略）`;
      if (used + 1 + tail.length <= maxChars) lines.push(tail);
      break;
    }
    lines.push(line);
    used += 1 + line.length;
  }
  const joined = lines.join("\n");
  return joined.length <= maxChars ? joined : `${joined.slice(0, Math.max(0, maxChars - 1))}…`;
}

function describe(t: Trigger, lang: "zh" | "en"): string {
  const title = (task: Task | undefined, run: Run) =>
    task ? `${task.id}「${task.title}」` : `run ${run.id.slice(0, 8)}`;
  if (t.kind === "stop") {
    const where = title(t.task, t.run);
    const tail = t.summary ? `\n${cleanOneLine(t.summary, 400)}` : "";
    return lang === "en"
      ? `[supervision] ${where} by ${t.run.agentId} reached a stop: ${t.outcome}.${tail}`
      : `【监督】${where}（${t.run.agentId}）到停点：${t.outcome}。${tail}`;
  }
  if (t.kind === "silent") {
    const where = title(t.task, t.run);
    return lang === "en"
      ? `[supervision] ${where} by ${t.run.agentId} has produced nothing for ${t.minutes} minutes.`
      : `【监督】${where}（${t.run.agentId}）已 ${t.minutes} 分钟没有任何动作。`;
  }
  if (t.kind === "blocker") {
    const e = t.entry;
    const summary = cleanOneLine(e.summary, 400);
    const refs = e.refs.length ? ` [${e.refs.slice(0, 4).join(", ")}]` : "";
    return lang === "en"
      ? `[board blocker] ${e.scopeType}:${e.scopeId}${e.taskId ? ` (task ${e.taskId})` : ""}${e.authorAgentId ? ` by ${e.authorAgentId}` : ""}: ${summary}${refs}`
      : `【黑板阻塞】${e.scopeType}:${e.scopeId}${e.taskId ? `（任务 ${e.taskId}）` : ""}${e.authorAgentId ? `（${e.authorAgentId}）` : ""}：${summary}${refs}`;
  }
  if (t.kind === "readback") return "";
  const scope = t.areaId ? `节点 ${t.areaId}` : "项目";
  return lang === "en"
    ? `[alignment] The person rewrote the "${t.section}" section of the ${t.areaId ? `node ${t.areaId}` : "project"} understanding:\n${t.text}\nRe-align the current understanding and any running work to it.`
    : `【对齐】人改写了${scope}共同理解的「${SECTION_ZH[t.section]}」：\n${t.text}\n据此重写「当前理解」，并纠正正在跑的工作。`;
}

export class SupervisionLoop {
  readonly #deps: SupervisionDeps;
  readonly #pending: Trigger[] = [];
  readonly #digest = new Map<string, DigestItem>();
  readonly #digestedRuns = new Map<string, string>();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #timerUrgent = false;
  #silence: ReturnType<typeof setInterval> | null = null;
  readonly #silentTold = new Set<string>();
  #off: Array<() => void> = [];
  #stopped = true;
  #lastWakeAt = 0;
  readonly #active = new Set<Promise<void>>();

  constructor(deps: SupervisionDeps) {
    this.#deps = deps;
  }

  get #now(): () => number {
    return this.#deps.now ?? Date.now;
  }

  get #starvationCount(): number {
    return this.#deps.starvationCount ?? DEFAULT_STARVATION_COUNT;
  }

  get #starvationAfterMs(): number {
    return this.#deps.starvationAfterMs ?? DEFAULT_STARVATION_AFTER_MS;
  }

  get #digestMaxChars(): number {
    return this.#deps.digestMaxChars ?? DEFAULT_DIGEST_MAX_CHARS;
  }

  start(): void {
    this.#stopped = false;
    this.#lastWakeAt = this.#now();
    const { store } = this.#deps;
    this.#off.push(
      store.onEvent((runId, event) => {
        this.#track(this.#onEvent(runId, event), runId);
      }),
    );
    if (typeof store.onBoardEntry === "function") {
      this.#off.push(
        store.onBoardEntry((entry) => {
          if (entry.kind === "blocker") this.boardBlocker(entry);
        }),
      );
    }
    if (this.#deps.snapshots)
      this.#off.push(
        store.subscribe((change) => {
          if (["runs", "workspaces", "inbox", "reviews"].includes(change.collection))
            this.#track(this.#scan());
        }),
      );
    const silentAfter = this.#deps.silentAfterMs ?? 0;
    if (silentAfter > 0) {
      this.#silence = setInterval(
        () => this.#track(this.#checkSilence(silentAfter)),
        Math.max(1000, silentAfter / 4),
      );
    }
    if (this.#deps.snapshots) this.#track(this.#scan(true));
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    for (const off of this.#off) off();
    this.#off = [];
    if (this.#timer) clearTimeout(this.#timer);
    if (this.#silence) clearInterval(this.#silence);
    this.#timer = null;
    this.#timerUrgent = false;
    this.#silence = null;
    this.#pending.length = 0;
    this.#digest.clear();
    await Promise.allSettled(this.#active);
  }

  #track(operation: Promise<void>, runId?: string): void {
    const settled = operation.catch((error: unknown) => {
      if (this.#stopped) return;
      const message = error instanceof Error ? error.message : String(error);
      if (runId)
        this.#deps.store.push(runId, {
          kind: "progress",
          at: new Date().toISOString(),
          text: message,
        });
      else console.error("Supervision failed:", message);
    });
    this.#active.add(settled);
    void settled.then(() => this.#active.delete(settled));
  }

  /** A person changed the shared understanding: the supervisor hears about it now. */
  understandingEdited(areaId: string | null, section: UnderstandingSection, text: string): void {
    this.#queue({ kind: "understanding", areaId, section, text });
  }

  /** A blackboard blocker bypasses quiescence wait immediately (0 delay). */
  boardBlocker(entry: BoardEntry): void {
    if (this.#stopped || !this.#deps.supervisorId()) return;
    this.#queueUrgent({ kind: "blocker", entry });
  }

  /** A workflow-file watcher is only a wake-up; the snapshot rereads every authority. */
  projectChanged(): void {
    if (this.#deps.snapshots) this.#track(this.#scan());
  }

  #hasActiveChildRuns(excludeRunId?: string): boolean {
    for (const run of this.#deps.store.runs.values()) {
      if (run.id === excludeRunId) continue;
      if (!run.taskId || this.#isSupervisor(run)) continue;
      if (run.outcome === "running" || run.queued === true) return true;
    }
    return false;
  }

  #isStarved(): boolean {
    return (
      this.#digest.size >= this.#starvationCount &&
      this.#now() - this.#lastWakeAt >= this.#starvationAfterMs
    );
  }

  #bufferDone(run: Run, task: Task | undefined, summary: string | null): void {
    if (this.#digestedRuns.has(run.id)) return;
    this.#digest.set(run.id, {
      runId: run.id,
      taskId: task?.id ?? run.taskId,
      title: task?.title ?? run.taskId,
      agentId: run.agentId,
      summary: summary ?? run.summary ?? "",
      inputRevision: task?.inputRevision ?? "",
    });
  }

  async #onEvent(runId: string, event: TimelineEvent): Promise<void> {
    if (this.#stopped || !this.#deps.supervisorId()) return;
    const run = this.#deps.store.runs.get(runId);
    if (!run || this.#isSupervisor(run)) return;

    // 1. Urgent stop points bypass wait immediately (0 delay).
    if (event.kind === "status" && URGENT_STOPS.has(event.outcome)) {
      this.#silentTold.delete(runId);
      const task = (await this.#deps.tasks()).find((item) => item.id === run.taskId);
      if (this.#stopped) return;
      if (this.#deps.snapshots && task) this.#queueUrgent({ kind: "readback", run, task });
      else
        this.#queueUrgent({
          kind: "stop",
          run,
          task,
          outcome: event.outcome,
          summary: event.summary ?? run.summary ?? null,
        });
      return;
    }

    // 2. Routine `done` completions apply Quiescence Join when sibling task runs are active/queued.
    if (event.kind === "status" && event.outcome === "done") {
      this.#silentTold.delete(runId);
      const task = (await this.#deps.tasks()).find((item) => item.id === run.taskId);
      if (this.#stopped) return;
      const peersActive = run.taskId ? this.#hasActiveChildRuns(runId) : false;
      if (peersActive) {
        this.#bufferDone(run, task, event.summary ?? run.summary ?? null);
        if (this.#isStarved()) this.#scheduleFlush(this.#deps.coalesceMs ?? 3000);
        return;
      }
      if (this.#digest.size > 0 && run.taskId) {
        this.#bufferDone(run, task, event.summary ?? run.summary ?? null);
        this.#scheduleFlush(this.#deps.coalesceMs ?? 3000);
        return;
      }
      if (this.#deps.snapshots && task) {
        this.#queue({ kind: "readback", run, task });
      } else {
        this.#queue({
          kind: "stop",
          run,
          task,
          outcome: event.outcome,
          summary: event.summary ?? run.summary ?? null,
        });
      }
      return;
    }

    // 3. Snapshot-backed mode handles non-status/stopped events while avoiding mid-wave chatter.
    if (this.#deps.snapshots) {
      this.#silentTold.delete(runId);
      const task = (await this.#deps.tasks()).find((item) => item.id === run.taskId);
      if (this.#stopped || !task || run.outcome === "stopped") return;
      if (run.outcome === "done" && this.#hasActiveChildRuns(runId)) {
        this.#bufferDone(run, task, run.summary);
        if (this.#isStarved()) this.#scheduleFlush(this.#deps.coalesceMs ?? 3000);
        return;
      }
      if (
        run.outcome === "done" &&
        (this.#digest.has(runId) || this.#digestedRuns.get(runId) === (task.inputRevision ?? ""))
      )
        return;
      if (run.outcome === "running" && this.#hasActiveChildRuns(runId)) return;
      this.#queue({ kind: "readback", run, task });
      return;
    }

    if (event.kind === "message" && event.writebackSource === "fallback" && run.taskId) {
      this.#silentTold.delete(runId);
      const task = (await this.#deps.tasks()).find((t) => t.id === run.taskId);
      if (this.#stopped) return;
      if (run.outcome === "done" && this.#hasActiveChildRuns(runId)) {
        this.#bufferDone(run, task, event.text || run.summary || null);
        if (this.#isStarved()) this.#scheduleFlush(this.#deps.coalesceMs ?? 3000);
        return;
      }
      this.#queue({
        kind: "stop",
        run,
        task,
        outcome: run.outcome,
        summary: event.text || run.summary || null,
      });
      return;
    }

    if (event.kind !== "status" || !STOPS.has(event.outcome)) return;
    this.#silentTold.delete(runId);
    const task = (await this.#deps.tasks()).find((t) => t.id === run.taskId);
    if (this.#stopped) return;
    this.#queue({
      kind: "stop",
      run,
      task,
      outcome: event.outcome,
      summary: event.summary ?? run.summary ?? null,
    });
  }

  async #scan(bootstrap = false): Promise<void> {
    if (this.#stopped || !this.#deps.supervisorId()) return;
    const tasks = new Map((await this.#deps.tasks()).map((task) => [task.id, task]));
    if (this.#stopped) return;
    const latest = new Map<string, Run>();
    for (const run of this.#deps.store.runs.values()) {
      if (!run.taskId || this.#isSupervisor(run)) continue;
      const before = latest.get(run.taskId);
      if (!before || before.startedAt.localeCompare(run.startedAt) < 0) latest.set(run.taskId, run);
    }
    for (const [taskId, task] of tasks) {
      const run = latest.get(taskId);
      // the person stopped it: their decision, nothing to supervise
      if (run?.outcome === "stopped") continue;
      if (bootstrap && this.#deps.snapshots) {
        const review = run ? this.#deps.store.reviews.get(run.id) : undefined;
        const completed = (task.workState ?? task.status) === "done";
        const actionable =
          run !== undefined &&
          (run.outcome !== "done" ||
            !completed ||
            review?.decision === "pending" ||
            review?.decision === "rejected");
        if (!(await this.#deps.snapshots.bootstrap(taskId, actionable))) continue;
      }
      if (run && run.outcome === "done") {
        if (this.#hasActiveChildRuns(run.id)) {
          if (!this.#digestedRuns.has(run.id)) {
            this.#bufferDone(run, task, run.summary);
            if (this.#isStarved()) this.#scheduleFlush(this.#deps.coalesceMs ?? 3000);
          }
          continue;
        }
        if (this.#digest.has(run.id)) {
          this.#scheduleFlush(this.#deps.coalesceMs ?? 3000);
          continue;
        }
        if (this.#digestedRuns.get(run.id) === (task.inputRevision ?? "")) continue;
      }
      if (run && run.outcome === "running" && this.#hasActiveChildRuns(run.id)) continue;
      this.#queue({ kind: "readback", ...(run ? { run } : {}), task });
    }
  }

  async #checkSilence(afterMs: number): Promise<void> {
    if (this.#stopped || !this.#deps.supervisorId()) return;
    const now = this.#now();
    for (const run of this.#deps.store.runs.values()) {
      if (run.outcome !== "running" || this.#isSupervisor(run) || this.#silentTold.has(run.id))
        continue;
      const idle = now - Date.parse(run.lastActivity);
      if (idle < afterMs) continue;
      this.#silentTold.add(run.id);
      const task = (await this.#deps.tasks()).find((t) => t.id === run.taskId);
      if (this.#stopped) return;
      this.#queue({ kind: "silent", run, task, minutes: Math.round(idle / 60_000) });
    }
  }

  /**
   * How long to hold wakes: after n supervisor turns in a row ended in failure, 1, 2, 4 … 30
   * minutes from the last one; 0 once a turn succeeds or the wait is over.
   */
  #failureBackoff(supervisorId: string): number {
    const own = [...this.#deps.store.runs.values()]
      .filter((run) => run.agentId === supervisorId && run.purpose === "supervision")
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    let failures = 0;
    for (const run of own) {
      if (run.outcome !== "failed") break;
      failures += 1;
    }
    if (failures === 0) return 0;
    const last = own[0]!;
    const since = this.#now() - Date.parse(last.endedAt ?? last.startedAt);
    const hold = Math.min(FAILURE_BACKOFF_MAX_MS, FAILURE_BACKOFF_MS * 2 ** (failures - 1));
    return Math.max(0, hold - since);
  }

  #isSupervisor(run: Run): boolean {
    return run.agentId === this.#deps.supervisorId() || run.purpose === "supervision";
  }

  #scheduleFlush(delayMs: number, urgent = false): void {
    if (this.#stopped || !this.#deps.supervisorId()) return;
    if (this.#timer) {
      if (!urgent || this.#timerUrgent) return;
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    this.#timerUrgent = urgent;
    this.#timer = setTimeout(() => this.#track(this.#flush()), delayMs);
  }

  #queue(trigger: Trigger): void {
    if (this.#stopped || !this.#deps.supervisorId()) return;
    this.#pending.push(trigger);
    this.#scheduleFlush(this.#deps.coalesceMs ?? 3000, false);
  }

  #queueUrgent(trigger: Trigger): void {
    if (this.#stopped || !this.#deps.supervisorId()) return;
    this.#pending.push(trigger);
    this.#scheduleFlush(0, true);
  }

  async #flush(): Promise<void> {
    this.#timer = null;
    this.#timerUrgent = false;
    const supervisorId = this.#deps.supervisorId();
    const batch = this.#pending.splice(0);
    const peersStillActive = this.#hasActiveChildRuns();
    const shouldFlushDigest = this.#digest.size > 0 && (!peersStillActive || this.#isStarved());
    const digestItems = shouldFlushDigest ? [...this.#digest.values()] : [];
    if (shouldFlushDigest) this.#digest.clear();

    if (!supervisorId || (!batch.length && !digestItems.length)) return;
    const wait = this.#failureBackoff(supervisorId);
    if (wait > 0) {
      // Waking a supervisor whose turns keep failing only adds failed runs: hold the batch.
      this.#pending.unshift(...batch);
      for (const item of digestItems) this.#digest.set(item.runId, item);
      this.#scheduleFlush(wait);
      return;
    }
    const lang = this.#deps.language();
    const retry: Trigger[] = [];
    let retryDigest = false;
    const digestRunIds = new Set(digestItems.map((item) => item.runId));
    const digestTaskIds = new Set(digestItems.map((item) => item.taskId).filter(Boolean));

    const snapshots = this.#deps.snapshots;
    const wakeDelivery = this.#deps.wakeDelivery;
    const readDelivery = this.#deps.readDelivery;
    const taskTriggers = new Map<string, Trigger>();
    for (const trigger of batch) {
      if (trigger.kind !== "understanding" && trigger.kind !== "blocker" && trigger.task) {
        if (digestTaskIds.has(trigger.task.id)) continue;
        taskTriggers.set(trigger.task.id, trigger);
      }
    }
    if (snapshots && wakeDelivery && readDelivery)
      for (const [taskId, trigger] of taskTriggers)
        try {
          const delivered = await snapshots.deliver(
            taskId,
            supervisorId,
            (readback) => describeSupervision(readback, lang),
            (plan) => wakeDelivery(plan.recipientId, plan),
            readDelivery,
          );
          if (delivered) this.#lastWakeAt = this.#now();
        } catch {
          retry.push(trigger);
        }

    const directRaw = batch.filter((trigger) => {
      if (trigger.kind === "stop" && digestRunIds.has(trigger.run.id)) return false;
      return (
        trigger.kind === "understanding" ||
        trigger.kind === "blocker" ||
        !snapshots ||
        !wakeDelivery ||
        !readDelivery ||
        !trigger.task
      );
    });
    const direct: Trigger[] = [];
    for (const trigger of directRaw) {
      if (trigger.kind === "stop") {
        const idx = direct.findIndex(
          (item) => item.kind === "stop" && item.run.id === trigger.run.id,
        );
        if (idx >= 0) {
          direct[idx] = trigger;
          continue;
        }
      }
      direct.push(trigger);
    }

    const parts: string[] = [];
    if (digestItems.length) {
      parts.push(
        formatSupervisionDigest(digestItems, lang, this.#digestMaxChars, peersStillActive),
      );
    }
    for (const trigger of direct) {
      const rendered = describe(trigger, lang);
      if (rendered) parts.push(rendered);
    }
    const text = parts.join("\n\n");
    if (text) {
      try {
        await this.#deps.wake(supervisorId, text);
        this.#lastWakeAt = this.#now();
        for (const item of digestItems) this.#digestedRuns.set(item.runId, item.inputRevision);
      } catch {
        retry.push(...direct);
        if (digestItems.length) retryDigest = true;
      }
    }

    if (retryDigest) {
      for (const item of digestItems) {
        if (!this.#digest.has(item.runId)) this.#digest.set(item.runId, item);
      }
    }
    if ((retry.length || retryDigest) && !this.#stopped) {
      if (retry.length) this.#pending.unshift(...retry);
      this.#scheduleFlush(Math.max(1000, this.#deps.coalesceMs ?? 3000), false);
    }
  }
}
