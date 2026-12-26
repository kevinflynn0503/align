import type {
  CheckResult,
  FileDiff,
  InboxItem,
  Review,
  Run,
  TimelineEvent,
  Workspace,
} from "@align/contracts";
import { DatabaseSync } from "node:sqlite";

import { BoardStore } from "../board.js";
import { getMeta, openDatabase, setMeta } from "./db.js";

/**
 * Every write the Host makes to the runtime database, in one place. The
 * in-memory `RunStore` maps stay the fast read path; this is what makes them
 * survive a restart, and what the two live-run unique indexes police.
 */

type Row = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const nullable = (value: unknown): string | null =>
  typeof value === "string" && value ? value : null;
const empty = (value: string | null): string | null => (value ? value : null);

/** The empty runtime scope is retained history, never an automatic resume candidate. */
/** A provider session and the directory the daemon ran it in. */
export interface ProviderSession {
  readonly sessionId: string;
  readonly workDir: string | null;
}

/** Every live Run ends with the Host, so a reason still marked as on its way waits for the next Run. */
function restartedDelivery(review: Review): Review {
  return (review.rejectDelivery === "started" || review.rejectDelivery === "queued") &&
    !review.rejectDeliveredTo
    ? { ...review, rejectDelivery: "waiting" }
    : review;
}

export function sessionKey(agentId: string, workspaceId: string, runtimeId: string): string {
  return `${agentId}\u0000${workspaceId}\u0000${runtimeId}`;
}

export interface ProcessRow {
  readonly pgid: number;
  readonly runId: string | null;
  readonly startedAt: string;
}

export class StateDb {
  readonly #db: DatabaseSync;
  readonly board: BoardStore;

  constructor(file: string, repoRoot: string) {
    this.#db = openDatabase(file);
    setMeta(this.#db, "repo_root", repoRoot);
    this.board = new BoardStore(this.#db);
  }

  get repoRoot(): string | null {
    return getMeta(this.#db, "repo_root");
  }

  close(): void {
    this.#db.close();
  }

  #all(sql: string, ...params: (string | number)[]): Row[] {
    return this.#db.prepare(sql).all(...params) as Row[];
  }

  // ── runs ─────────────────────────────────────────────────────────────
  runs(id?: string): Run[] {
    const rows =
      id === undefined
        ? this.#all("SELECT * FROM run ORDER BY started_at")
        : this.#all("SELECT * FROM run WHERE id = ?", id);
    return rows.map((r) => ({
      id: text(r.id),
      taskId: text(r.task_id),
      ...(nullable(r.channel_id) ? { channelId: text(r.channel_id) } : {}),
      ...(nullable(r.conversation_id) ? { conversationId: text(r.conversation_id) } : {}),
      ...(nullable(r.context_snapshot_id)
        ? { contextSnapshotId: text(r.context_snapshot_id) }
        : {}),
      ...(r.kind === "chat" || r.kind === "supervision" ? { purpose: r.kind } : {}),
      agentId: text(r.agent_id),
      workspaceId: text(r.workspace_id),
      model: text(r.model),
      effort: text(r.effort),
      outcome: text(r.outcome) as Run["outcome"],
      startedAt: text(r.started_at),
      endedAt: nullable(r.ended_at),
      summary: nullable(r.summary),
      changedFiles: Number(r.changed_files ?? 0),
      lastActivity: text(r.last_activity),
    }));
  }

  /**
   * `ON CONFLICT(id)` and not `INSERT OR REPLACE`: replacing would silently
   * delete the row a live-run index collides with instead of raising, and that
   * index is exactly what has to be heard (32 §8.3).
   */
  saveRun(run: Run): void {
    this.#db
      .prepare(
        `INSERT INTO run
         (id, task_id, agent_id, workspace_id, model, effort, outcome,
          started_at, ended_at, summary, changed_files, last_activity, conversation_id, context_snapshot_id, kind, squad_scope, channel_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           task_id = excluded.task_id, agent_id = excluded.agent_id,
           workspace_id = excluded.workspace_id, model = excluded.model,
           effort = excluded.effort, outcome = excluded.outcome,
           started_at = excluded.started_at, ended_at = excluded.ended_at,
           summary = excluded.summary, changed_files = excluded.changed_files,
           last_activity = excluded.last_activity, conversation_id = excluded.conversation_id,
           context_snapshot_id = excluded.context_snapshot_id, kind = excluded.kind, squad_scope = excluded.squad_scope, channel_id = excluded.channel_id`,
      )
      .run(
        run.id,
        empty(run.taskId),
        run.agentId,
        empty(run.workspaceId),
        run.model,
        run.effort,
        run.outcome,
        run.startedAt,
        run.endedAt,
        run.summary,
        run.changedFiles,
        run.lastActivity,
        run.conversationId ?? null,
        run.contextSnapshotId ?? null,
        run.purpose ?? "dispatch",
        null,
        run.channelId ?? null,
      );
  }

  deleteRun(id: string): void {
    this.#db.prepare("DELETE FROM run WHERE id = ?").run(id);
  }

  // ── workspaces ───────────────────────────────────────────────────────
  workspaces(): Workspace[] {
    return this.#all("SELECT * FROM workspace").map((r) => ({
      id: text(r.id),
      kind: text(r.kind) as "worktree" | "shared",
      path: text(r.path),
      branch: nullable(r.branch),
      baseCommit: text(r.base_commit),
      dirty: Number(r.dirty) === 1,
      taskId: nullable(r.task_id),
      ...(r.origin
        ? { origin: JSON.parse(text(r.origin)) as NonNullable<Workspace["origin"]> }
        : {}),
      ...(r.setup_phase
        ? { setupPhase: text(r.setup_phase) as NonNullable<Workspace["setupPhase"]> }
        : {}),
    }));
  }

  saveWorkspace(ws: Workspace): void {
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO workspace (id, kind, path, branch, base_commit, task_id, dirty, origin, setup_phase)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ws.id,
        ws.kind,
        ws.path,
        ws.branch,
        ws.baseCommit,
        ws.taskId,
        ws.dirty ? 1 : 0,
        ws.origin ? JSON.stringify(ws.origin) : null,
        ws.setupPhase ?? null,
      );
  }

  deleteWorkspace(id: string): void {
    this.#db.prepare("DELETE FROM workspace WHERE id = ?").run(id);
  }

  // ── inbox ────────────────────────────────────────────────────────────
  inbox(): InboxItem[] {
    return this.#all("SELECT payload FROM inbox WHERE resolved_at IS NULL ORDER BY created_at").map(
      (r) => JSON.parse(text(r.payload)) as InboxItem,
    );
  }

  saveInbox(item: InboxItem): void {
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO inbox (id, kind, run_id, task_id, agent_id, payload, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        item.id,
        item.kind,
        item.runId,
        item.taskId,
        item.agentId,
        JSON.stringify(item),
        item.createdAt,
      );
  }

  /** A resolved item leaves the Inbox but stays in the table as history. */
  resolveInbox(id: string, at: string): void {
    this.#db.prepare("UPDATE inbox SET resolved_at = ? WHERE id = ?").run(at, id);
  }

  // ── reviews ──────────────────────────────────────────────────────────
  reviews(): Review[] {
    return this.#all("SELECT * FROM review").map((r) =>
      restartedDelivery({
        runId: text(r.run_id),
        taskId: text(r.task_id),
        files: JSON.parse(text(r.files)) as FileDiff[],
        checks: JSON.parse(text(r.checks)) as CheckResult[],
        decision: text(r.decision) as Review["decision"],
        rejectReason: nullable(r.reason),
        decidedAt: nullable(r.decided_at),
        ...(r.verification
          ? (JSON.parse(text(r.verification)) as Pick<
              Review,
              "version" | "mergedCommit" | "cleanupError" | "rejectDelivery" | "rejectDeliveredTo"
            >)
          : {}),
      }),
    );
  }

  saveReview(review: Review): void {
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO review (run_id, task_id, files, checks, decision, reason, decided_at, verification)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        review.runId,
        review.taskId,
        JSON.stringify(review.files),
        JSON.stringify(review.checks),
        review.decision,
        review.rejectReason,
        review.decidedAt,
        JSON.stringify({
          ...(review.version ? { version: review.version } : {}),
          ...(review.mergedCommit ? { mergedCommit: review.mergedCommit } : {}),
          ...(review.cleanupError ? { cleanupError: review.cleanupError } : {}),
          ...(review.rejectDelivery ? { rejectDelivery: review.rejectDelivery } : {}),
          ...(review.rejectDeliveredTo ? { rejectDeliveredTo: review.rejectDeliveredTo } : {}),
        }),
      );
  }

  deleteReview(runId: string): void {
    this.#db.prepare("DELETE FROM review WHERE run_id = ?").run(runId);
  }

  // ── provider sessions (Agent × workspace × runtime) ───────────────────
  sessions(): Map<string, ProviderSession> {
    return new Map(
      this.#all(
        "SELECT agent_id, workspace_id, runtime_id, provider_session_id, work_dir FROM runtime_session WHERE runtime_id != ''",
      ).map((r) => [
        sessionKey(text(r.agent_id), text(r.workspace_id), text(r.runtime_id)),
        { sessionId: text(r.provider_session_id), workDir: nullable(r.work_dir) },
      ]),
    );
  }

  saveSession(
    agentId: string,
    workspaceId: string,
    runtimeId: string,
    session: ProviderSession,
    at: string,
  ): void {
    this.#db
      .prepare(
        `INSERT INTO runtime_session (agent_id, workspace_id, runtime_id, provider_session_id, work_dir, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(agent_id, workspace_id, runtime_id) DO UPDATE SET
           provider_session_id = excluded.provider_session_id,
           work_dir = excluded.work_dir,
           last_used_at = excluded.last_used_at`,
      )
      .run(agentId, workspaceId, runtimeId, session.sessionId, session.workDir, at, at);
  }

  /** Forget one provider handle that cannot be resumed. */
  deleteSession(agentId: string, workspaceId: string, runtimeId: string): void {
    this.#db
      .prepare(
        "DELETE FROM runtime_session WHERE agent_id = ? AND workspace_id = ? AND runtime_id = ?",
      )
      .run(agentId, workspaceId, runtimeId);
  }

  // ── events ───────────────────────────────────────────────────────────
  appendEvent(runId: string, taskId: string | null, seq: number, event: TimelineEvent): void {
    this.#db
      .prepare(
        "INSERT INTO event (run_id, task_id, seq, at, kind, payload) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(runId, empty(taskId), seq, event.at, event.kind, JSON.stringify(event));
  }

  /** Highest `seq` per Run, so a restarted Host keeps counting where it stopped. */
  seqs(): Map<string, number> {
    return new Map(
      this.#all("SELECT run_id, MAX(seq) AS seq FROM event GROUP BY run_id").map((r) => [
        text(r.run_id),
        Number(r.seq ?? 0),
      ]),
    );
  }

  eventsOf(runId: string): TimelineEvent[] {
    return this.#all("SELECT payload FROM event WHERE run_id = ? ORDER BY seq", runId).map(
      (r) => JSON.parse(text(r.payload)) as TimelineEvent,
    );
  }

  eventsOfTask(taskId: string): (TimelineEvent & { runId: string })[] {
    return this.#all(
      "SELECT run_id, payload FROM event WHERE task_id = ? ORDER BY at, seq",
      taskId,
    ).map((r) => ({
      ...(JSON.parse(text(r.payload)) as TimelineEvent),
      runId: text(r.run_id),
    }));
  }

  // ── process groups ───────────────────────────────────────────────────
  processes(): ProcessRow[] {
    return this.#all("SELECT * FROM process").map((r) => ({
      pgid: Number(r.pgid),
      runId: nullable(r.run_id),
      startedAt: text(r.started_at),
    }));
  }

  addProcess(pgid: number, runId: string, startedAt: string): void {
    this.#db
      .prepare("INSERT OR REPLACE INTO process (pgid, run_id, started_at) VALUES (?, ?, ?)")
      .run(pgid, runId, startedAt);
  }

  removeProcess(pgid: number): void {
    this.#db.prepare("DELETE FROM process WHERE pgid = ?").run(pgid);
  }
}
