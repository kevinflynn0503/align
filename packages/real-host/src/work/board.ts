import type {
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardEntryKind,
  BoardPostInput,
  BoardReadQuery,
  BoardTaskChange,
  BoardTransition,
  BoardReadResult,
  BoardScopeType,
} from "@align/contracts";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

const SCOPE_TYPES = new Set<BoardScopeType>(["project", "channel", "task"]);
const ENTRY_KINDS = new Set<BoardEntryKind>([
  "progress",
  "decision",
  "blocker",
  "handoff",
  "digest",
]);
const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 200;
const DEFAULT_TTL_SEC = 1800;
const MIN_TTL_SEC = 10;
const MAX_TTL_SEC = 86_400;

type Row = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const nullable = (value: unknown): string | null =>
  typeof value === "string" && value ? value : null;

function parseStringArray(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function normalizeStringList(values: readonly string[] | undefined): string[] {
  if (!values?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const item = raw.trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function transition(raw: unknown): BoardTransition | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    const record = JSON.parse(raw);
    const valid = (v: unknown) =>
      v === null ||
      (typeof v === "object" &&
        v !== null &&
        "kind" in v &&
        (v.kind === "agent" || v.kind === "person") &&
        "id" in v &&
        typeof v.id === "string");
    if (
      record &&
      valid(record.from) &&
      valid(record.to) &&
      (record.parentTaskId === null || typeof record.parentTaskId === "string")
    )
      return record as BoardTransition;
  } catch {
    /* A damaged snapshot must not hide the rest of the log. */
  }
  return undefined;
}

function entryFromRow(row: Row): BoardEntry {
  const change = transition(row.transition_json);
  return {
    ...(change ? { transition: change } : {}),
    id: text(row.id),
    seq: Number(row.seq ?? 0),
    scopeType: text(row.scope_type) as BoardScopeType,
    scopeId: text(row.scope_id),
    kind: text(row.kind) as BoardEntryKind,
    summary: text(row.summary),
    authorAgentId: nullable(row.author_agent_id),
    authorRunId: nullable(row.author_run_id),
    taskId: nullable(row.task_id),
    refs: parseStringArray(row.refs),
    createdAt: text(row.created_at),
  };
}

function claimFromRow(row: Row): BoardClaim {
  return {
    id: text(row.id),
    runId: text(row.run_id),
    taskId: nullable(row.task_id),
    agentId: nullable(row.agent_id),
    channelId: nullable(row.channel_id),
    paths: parseStringArray(row.paths),
    claimedAt: text(row.claimed_at),
    expiresAt: text(row.expires_at),
  };
}

/**
 * Lightweight SQLite-backed tree blackboard (project / channel / task scopes)
 * and run-scoped exclusive path claims. Zero external daemon required.
 */
export class BoardStore {
  constructor(private readonly db: DatabaseSync) {}

  list(query?: BoardReadQuery | null): BoardReadResult {
    const q = query ?? {};
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (q.scopeType) {
      if (!SCOPE_TYPES.has(q.scopeType)) throw new Error(`Invalid board scopeType: ${q.scopeType}`);
      clauses.push("scope_type = ?");
      params.push(q.scopeType);
    }
    if (q.scopeId !== undefined && q.scopeId !== "") {
      clauses.push("scope_id = ?");
      params.push(q.scopeId);
    }
    if (q.excludeProgress) clauses.push("kind <> 'progress'");
    if (q.taskId) {
      clauses.push("(task_id = ? OR (task_id IS NULL AND scope_type = 'task' AND scope_id = ?))");
      params.push(q.taskId, q.taskId);
    }
    const rawLimit = q.limit ?? DEFAULT_LIMIT;
    const limit = Math.max(1, Math.min(MAX_LIMIT, Math.floor(Number(rawLimit) || DEFAULT_LIMIT)));

    let rows: Row[];
    if (q.sinceSeq !== undefined && Number.isFinite(q.sinceSeq)) {
      const since = Math.max(0, Math.floor(q.sinceSeq));
      const where = [...clauses, "seq > ?"].join(" AND ");
      rows = this.db
        .prepare(`SELECT * FROM board_entry WHERE ${where} ORDER BY seq ASC LIMIT ?`)
        .all(...params, since, limit) as Row[];
      const entries = rows.map(entryFromRow);
      const latestSeq = entries.length ? entries[entries.length - 1]!.seq : since;
      return { entries, latestSeq };
    }

    const whereClause = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    rows = this.db
      .prepare(
        `SELECT * FROM (SELECT * FROM board_entry ${whereClause} ORDER BY seq DESC LIMIT ?) ORDER BY seq ASC`,
      )
      .all(...params, limit) as Row[];
    const entries = rows.map(entryFromRow);
    const latestSeq = entries.length ? entries[entries.length - 1]!.seq : 0;
    return { entries, latestSeq };
  }

  post(input: BoardPostInput | BoardTaskChange["post"], snapshot?: BoardTransition): BoardEntry {
    const { kind } = input;
    if (!SCOPE_TYPES.has(input.scopeType))
      throw new Error(`Invalid board scopeType: ${input.scopeType}`);
    if (!snapshot && !ENTRY_KINDS.has(input.kind))
      throw new Error(`Invalid board kind: ${input.kind}`);
    const scopeId = input.scopeId.trim();
    if (!scopeId) throw new Error("Board scopeId is required");
    const summary = input.summary.trim();
    if (!summary) throw new Error("Board summary is required");
    const refs = normalizeStringList(input.refs);
    const id = `brd-${randomUUID().slice(0, 12)}`;
    const createdAt = new Date().toISOString();
    const authorAgentId = input.authorAgentId?.trim() || null;
    const authorRunId = input.authorRunId?.trim() || null;
    const taskId = input.taskId?.trim() || null;
    const result = this.db
      .prepare(
        `INSERT INTO board_entry
         (id, scope_type, scope_id, kind, summary, author_agent_id, author_run_id, task_id, refs, created_at, transition_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.scopeType,
        scopeId,
        kind,
        summary,
        authorAgentId,
        authorRunId,
        taskId,
        JSON.stringify(refs),
        createdAt,
        snapshot ? JSON.stringify(snapshot) : null,
      );
    const seq = Number(result.lastInsertRowid);
    return {
      id,
      seq,
      scopeType: input.scopeType,
      scopeId,
      kind,
      ...(snapshot ? { transition: snapshot } : {}),
      summary,
      authorAgentId,
      authorRunId,
      taskId,
      refs,
      createdAt,
    };
  }

  claims(channelId?: string, nowIso = new Date().toISOString()): readonly BoardClaim[] {
    const rows =
      channelId !== undefined && channelId !== ""
        ? (this.db
            .prepare(
              "SELECT * FROM board_claim WHERE expires_at > ? AND channel_id = ? ORDER BY claimed_at ASC",
            )
            .all(nowIso, channelId) as Row[])
        : (this.db
            .prepare("SELECT * FROM board_claim WHERE expires_at > ? ORDER BY claimed_at ASC")
            .all(nowIso) as Row[]);
    return rows.map(claimFromRow);
  }

  claim(input: BoardClaimInput, nowMs = Date.now()): BoardClaim {
    const runId = input.runId.trim();
    if (!runId) throw new Error("Board claim requires runId");
    const paths = normalizeStringList(input.paths);
    if (!paths.length) throw new Error("Board claim requires at least one path");
    const rawTtl = input.ttlSec ?? DEFAULT_TTL_SEC;
    const ttlSec = Math.max(
      MIN_TTL_SEC,
      Math.min(MAX_TTL_SEC, Math.floor(Number.isFinite(rawTtl) ? rawTtl : DEFAULT_TTL_SEC)),
    );
    const claimedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + ttlSec * 1000).toISOString();
    const id = `clm-${randomUUID().slice(0, 12)}`;
    const taskId = input.taskId?.trim() || null;
    const agentId = input.agentId?.trim() || null;
    const channelId = input.channelId?.trim() || null;

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare("DELETE FROM board_claim WHERE run_id = ? OR expires_at <= ?")
        .run(runId, claimedAt);
      this.db
        .prepare(
          `INSERT INTO board_claim
           (id, run_id, task_id, agent_id, channel_id, paths, claimed_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, runId, taskId, agentId, channelId, JSON.stringify(paths), claimedAt, expiresAt);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    return {
      id,
      runId,
      taskId,
      agentId,
      channelId,
      paths,
      claimedAt,
      expiresAt,
    };
  }

  releaseByRun(runId: string): boolean {
    const result = this.db.prepare("DELETE FROM board_claim WHERE run_id = ?").run(runId);
    return Number(result.changes ?? 0) > 0;
  }
}
