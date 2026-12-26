import type {
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardPostInput,
  BoardTaskChange,
  BoardTransition,
  BoardReadQuery,
  BoardReadResult,
  Change,
  Collection,
  InboxItem,
  Language,
  Review,
  Run,
  TimelineEvent,
  Workspace,
} from "@align/contracts";
import { hostText } from "@align/contracts";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { violatedLiveIndex } from "./store/db.js";
import { sweepOrphans, type GroupSampler, type SweepResult } from "./store/orphans.js";
import { sessionKey, StateDb, type ProviderSession } from "./store/persist.js";
import { canonicalRoot, projectStateDir } from "./store/project-registry.js";

export type { ProviderSession } from "./store/persist.js";
import { appendEventLine } from "./store/run-dir.js";

/**
 * Runtime facts (docs/product/32 §10.2): Runs, Workspaces, Inbox, Reviews,
 * provider sessions and Run events. The Maps are the read path; every change
 * goes straight through to `state.db` and, for events, to
 * `runs/<id>/events.jsonl`. Losing the directory loses history, never the
 * project.
 */

/** How many events per Run stay in memory; the full history lives in SQLite. */
const EVENT_LIMIT = 5000;

const RESTART_SUMMARY: Record<Language, string> = {
  zh: "Host 重启，执行中断",
  en: "The Host restarted; this run was interrupted",
};

type Listener = (change: Change) => void;
type EventListener = (runId: string, event: TimelineEvent) => void;
type BoardListener = (entry: BoardEntry) => void;

export interface RunStoreOptions {
  /** Language of the sentences the store itself writes onto a Run. */
  readonly language?: Language;
}

export class RunStore {
  readonly dir: string;
  readonly runs = new Map<string, Run>();
  readonly workspaces = new Map<string, Workspace>();
  readonly inbox = new Map<string, InboxItem>();
  readonly reviews = new Map<string, Review>();
  /** Provider sessions by Agent × workspace × runtime; see `sessionFor`. */
  readonly sessions = new Map<string, ProviderSession>();
  readonly events = new Map<string, TimelineEvent[]>();
  readonly #listeners = new Set<Listener>();
  readonly #eventListeners = new Set<EventListener>();
  readonly #boardListeners = new Set<BoardListener>();
  readonly #seq = new Map<string, number>();
  readonly #language: Language;
  readonly #repoRoot: string;
  #db: StateDb | null = null;

  constructor(
    repoRoot: string,
    baseDir = join(homedir(), ".align"),
    options: RunStoreOptions = {},
  ) {
    this.#repoRoot = canonicalRoot(repoRoot);
    this.dir = projectStateDir(baseDir, this.#repoRoot);
    this.#language = options.language ?? "zh";
  }

  get #d(): StateDb {
    if (!this.#db) throw new Error(hostText(this.#language).errors.noProject);
    return this.#db;
  }

  async load(): Promise<void> {
    await mkdir(join(this.dir, "runs"), { recursive: true });
    const db = new StateDb(join(this.dir, "state.db"), this.#repoRoot);
    this.#db = db;
    const at = new Date().toISOString();
    const interrupted: string[] = [];
    for (const run of db.runs()) {
      // A CLI process cannot survive its Host; anything that looked live was
      // cut short and can be continued with `resumeRun` (32 §4.5, §11.4).
      const wasLive = run.outcome === "running" || run.outcome === "waiting_human";
      const restored: Run = wasLive
        ? {
            ...run,
            outcome: "interrupted",
            endedAt: run.endedAt ?? at,
            summary: RESTART_SUMMARY[this.#language],
          }
        : run;
      this.runs.set(run.id, restored);
      if (wasLive) {
        db.saveRun(restored);
        interrupted.push(run.id);
      }
    }
    for (const ws of db.workspaces()) this.workspaces.set(ws.id, ws);
    for (const item of db.inbox()) this.inbox.set(item.id, item);
    for (const review of db.reviews()) this.reviews.set(review.runId, review);
    for (const [key, session] of db.sessions()) this.sessions.set(key, session);
    for (const [runId, seq] of db.seqs()) {
      this.#seq.set(runId, seq);
      this.events.set(runId, db.eventsOf(runId).slice(-EVENT_LIMIT));
    }
    // The timeline says why the Run ended, in the same word `run.outcome` uses.
    for (const runId of interrupted)
      this.push(runId, {
        kind: "status",
        at,
        outcome: "interrupted",
        summary: RESTART_SUMMARY[this.#language],
      });
  }

  /**
   * Graceful counterpart of the recovery in `load`: on a Host shutdown every
   * live Run is marked `interrupted` before its session is torn down, so the
   * dying CLI's last words cannot end it as `done` or `failed` a moment later.
   */
  interruptLive(): string[] {
    const at = new Date().toISOString();
    const summary = RESTART_SUMMARY[this.#language];
    const ids: string[] = [];
    for (const run of this.runs.values()) {
      if (run.outcome !== "running" && run.outcome !== "waiting_human") continue;
      this.updateRun(run.id, { outcome: "interrupted", endedAt: at, summary });
      this.push(run.id, { kind: "status", at, outcome: "interrupted", summary });
      ids.push(run.id);
    }
    return ids;
  }

  /** Kills the process groups a previous Host generation left behind. */
  sweep(sample: GroupSampler, graceMs?: number): Promise<SweepResult> {
    return sweepOrphans(this.#d, graceMs, sample);
  }

  close(): void {
    this.#db?.close();
    this.#db = null;
  }

  /** Writes the whole in-memory state through. Cheap enough to call often. */
  save(): void {
    if (!this.#db) return;
    for (const collection of ["runs", "workspaces", "inbox", "reviews"] as const)
      this.#persist(collection);
    const at = new Date().toISOString();
    for (const [key, session] of this.sessions) {
      const [agentId, workspaceId, runtimeId] = key.split("\u0000");
      this.#d.saveSession(agentId ?? "", workspaceId ?? "", runtimeId ?? "", session, at);
    }
  }

  subscribe(l: Listener): () => void {
    this.#listeners.add(l);
    return () => this.#listeners.delete(l);
  }
  onEvent(l: EventListener): () => void {
    this.#eventListeners.add(l);
    return () => this.#eventListeners.delete(l);
  }
  onBoardEntry(l: BoardListener): () => void {
    this.#boardListeners.add(l);
    return () => this.#boardListeners.delete(l);
  }

  /**
   * Persists what changed, then tells the listeners. A live-Run unique index
   * rejection surfaces as the same "agent busy" / "task already running" error
   * the Engine raises, and the rejected Run never reaches the Maps.
   */
  emit(collection: Collection, ids?: readonly string[]): void {
    this.#persist(collection, ids);
    const change: Change = ids ? { collection, ids } : { collection };
    for (const l of this.#listeners) l(change);
  }

  #persist(collection: Collection, ids?: readonly string[]): void {
    if (!this.#db) return;
    switch (collection) {
      case "runs":
        return this.#persistRuns(ids ?? [...this.runs.keys()]);
      case "workspaces":
        for (const id of ids ?? [...this.workspaces.keys()]) {
          const ws = this.workspaces.get(id);
          if (ws) this.#d.saveWorkspace(ws);
          else this.#d.deleteWorkspace(id);
        }
        return;
      case "inbox":
        for (const id of ids ?? [...this.inbox.keys()]) {
          const item = this.inbox.get(id);
          if (item) this.#d.saveInbox(item);
          else this.#d.resolveInbox(id, new Date().toISOString());
        }
        return;
      case "reviews":
        for (const id of ids ?? [...this.reviews.keys()]) {
          const review = this.reviews.get(id);
          if (review) this.#d.saveReview(review);
          else this.#d.deleteReview(id);
        }
        return;
      default:
        return;
    }
  }

  #persistRuns(ids: readonly string[]): void {
    for (const id of ids) {
      const run = this.runs.get(id);
      if (!run) {
        this.#d.deleteRun(id);
        continue;
      }
      try {
        this.#d.saveRun(run);
      } catch (error) {
        // An UPDATE rejection must restore the durable row; only a rejected
        // first INSERT has no history to retain in the read cache.
        const previous = this.#d.runs(id)[0];
        if (previous) this.runs.set(id, previous);
        else this.runs.delete(id);
        const index = violatedLiveIndex(error);
        if (!index) throw error;
        const text = hostText(this.#language).errors;
        if (index === "conversation" || index === "request")
          throw new Error("The question or request already has an active execution");
        throw new Error(text.taskAlreadyRunning);
      }
    }
  }

  push(runId: string, event: TimelineEvent): void {
    const list = this.events.get(runId) ?? [];
    list.push(event);
    if (list.length > EVENT_LIMIT) list.splice(0, list.length - EVENT_LIMIT);
    this.events.set(runId, list);
    const run = this.runs.get(runId);
    if (this.#db) {
      const seq = (this.#seq.get(runId) ?? 0) + 1;
      this.#seq.set(runId, seq);
      this.#d.appendEvent(runId, run?.taskId || null, seq, event);
      appendEventLine(this.dir, runId, JSON.stringify({ seq, ...event }));
    }
    if (run) this.runs.set(runId, { ...run, lastActivity: event.at });
    for (const l of this.#eventListeners) l(runId, event);
    this.emit("runs", [runId]);
  }

  /** Full event history of a Run, past the in-memory cap. */
  history(runId: string): TimelineEvent[] {
    if (!this.#db) return [...(this.events.get(runId) ?? [])];
    return this.#d.eventsOf(runId);
  }

  /** Allocation recovery reads the persistent row even when this Host's cache predates it. */
  findPersistedRun(runId: string): Run | null {
    return this.#db ? (this.#d.runs(runId)[0] ?? null) : (this.runs.get(runId) ?? null);
  }

  persistedInbox(): readonly InboxItem[] {
    return this.#db ? this.#d.inbox() : [...this.inbox.values()];
  }

  /** Every event of every Run of a Task, oldest first. */
  taskHistory(taskId: string): (TimelineEvent & { runId: string })[] {
    if (!this.#db) return [];
    return this.#d.eventsOfTask(taskId);
  }

  updateRun(runId: string, patch: Partial<Run>): Run | undefined {
    const run = this.runs.get(runId);
    if (!run) return undefined;
    const next = { ...run, ...patch };
    this.runs.set(runId, next);
    this.emit("runs", [runId]);
    return next;
  }

  /**
   * A handle only belongs to the runtime that produced it. Switching CLI
   * starts its own context; switching back can continue that CLI's context,
   * including after a Host restart.
   */
  sessionFor(agentId: string, workspaceId: string, runtimeId: string): ProviderSession | null {
    return this.sessions.get(sessionKey(agentId, workspaceId, runtimeId)) ?? null;
  }

  /**
   * Remembers the provider session and the directory the daemon ran it in
   * (its `prior_work_dir` next time), so a turn after a Host restart resumes.
   */
  setSessionFor(
    agentId: string,
    workspaceId: string,
    runtimeId: string,
    session: ProviderSession,
  ): void {
    if (!runtimeId) throw new Error("A provider session needs its runtime identity");
    this.sessions.set(sessionKey(agentId, workspaceId, runtimeId), session);
    if (this.#db)
      this.#d.saveSession(agentId, workspaceId, runtimeId, session, new Date().toISOString());
  }

  /**
   * Drop a provider handle that cannot be resumed. The conversation/run
   * history remains intact; the next turn starts a fresh provider session.
   */
  clearSessionFor(agentId: string, workspaceId: string, runtimeId: string): void {
    if (!runtimeId) return;
    this.sessions.delete(sessionKey(agentId, workspaceId, runtimeId));
    if (this.#db) this.#d.deleteSession(agentId, workspaceId, runtimeId);
  }

  // ── process groups (orphan sweep) ─────────────────────────────────────
  registerProcess(pgid: number, runId: string): void {
    if (this.#db) this.#d.addProcess(pgid, runId, new Date().toISOString());
  }

  releaseProcess(pgid: number): void {
    if (this.#db) this.#d.removeProcess(pgid);
  }

  liveProcessGroupsFor(runId: string): readonly { pgid: number; startedAt: string }[] {
    return this.#db
      ? this.#d
          .processes()
          .filter((row) => row.runId === runId)
          .map(({ pgid, startedAt }) => ({ pgid, startedAt }))
      : [];
  }

  livePgids(): number[] {
    return this.#db ? this.#d.processes().map((p) => p.pgid) : [];
  }

  // ── lightweight tree blackboard ──────────────────────────────────────
  boardEntries(query?: BoardReadQuery): BoardReadResult {
    return this.#db ? this.#d.board.list(query) : { entries: [], latestSeq: 0 };
  }

  postBoardEntry(
    input: BoardPostInput | BoardTaskChange["post"],
    snapshot?: BoardTransition,
  ): BoardEntry {
    const entry = this.#d.board.post(input, snapshot);
    for (const listener of this.#boardListeners) listener(entry);
    this.emit("board", [entry.id]);
    return entry;
  }

  boardClaims(channelId?: string): readonly BoardClaim[] {
    return this.#db ? this.#d.board.claims(channelId) : [];
  }

  claimBoardPaths(input: BoardClaimInput): BoardClaim {
    const claim = this.#d.board.claim(input);
    this.emit("board", [claim.id]);
    return claim;
  }

  releaseBoardClaim(runId: string): void {
    if (!this.#db) return;
    if (this.#d.board.releaseByRun(runId)) this.emit("board", [runId]);
  }
}
