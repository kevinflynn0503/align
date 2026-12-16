import { DatabaseSync } from "node:sqlite";

/**
 * The runtime database of one repository (docs/product/32 §10.2). One file per
 * project, one writer (the Host process), WAL so a reader never blocks it.
 *
 * One deviation from the DDL in §10.2, because the concept it carries does not
 * exist yet: `turn` is not created at all. `run` carries `last_activity`
 * because the Run object has it. Provider handles are keyed by Agent ×
 * workspace × runtime, with the directory the daemon ran them in. Tables and
 * columns no code reads any more (`session_by_run`, `session`, rows without a
 * runtime) stay on disk untouched.
 */

export const SCHEMA_VERSION = 10;

/** One statement per schema version; index `n` migrates version `n` to `n + 1`. */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE session   (run_id TEXT PRIMARY KEY, provider_session_id TEXT NOT NULL,
                          created_at TEXT NOT NULL, last_used_at TEXT NOT NULL);
  CREATE TABLE workspace (id TEXT PRIMARY KEY, kind TEXT NOT NULL, path TEXT NOT NULL, branch TEXT,
                          base_commit TEXT NOT NULL, task_id TEXT, dirty INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE run       (id TEXT PRIMARY KEY, task_id TEXT, agent_id TEXT NOT NULL, workspace_id TEXT,
                          session_id TEXT, kind TEXT NOT NULL DEFAULT 'dispatch',
                          model TEXT, effort TEXT, outcome TEXT NOT NULL,
                          started_at TEXT NOT NULL, ended_at TEXT, summary TEXT,
                          changed_files INTEGER NOT NULL DEFAULT 0, last_activity TEXT NOT NULL);
  CREATE UNIQUE INDEX run_live_task  ON run(task_id)  WHERE outcome IN ('running','waiting_human') AND task_id IS NOT NULL;
  CREATE UNIQUE INDEX run_live_agent ON run(agent_id) WHERE outcome IN ('running','waiting_human');
  CREATE TABLE event     (run_id TEXT, task_id TEXT, seq INTEGER NOT NULL, at TEXT NOT NULL,
                          kind TEXT NOT NULL, payload TEXT NOT NULL);
  CREATE INDEX event_run  ON event(run_id, seq);
  CREATE INDEX event_task ON event(task_id, at);
  CREATE TABLE inbox     (id TEXT PRIMARY KEY, kind TEXT NOT NULL, run_id TEXT, task_id TEXT, agent_id TEXT,
                          payload TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT, answer TEXT);
  CREATE TABLE review    (run_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, files TEXT NOT NULL,
                          checks TEXT NOT NULL, decision TEXT NOT NULL, reason TEXT, decided_at TEXT);
  CREATE TABLE process   (pgid INTEGER PRIMARY KEY, run_id TEXT, started_at TEXT NOT NULL);
  `,
  `
  ALTER TABLE session RENAME TO session_by_run;
  CREATE TABLE session   (agent_id TEXT NOT NULL, workspace_id TEXT NOT NULL,
                          provider_session_id TEXT NOT NULL,
                          created_at TEXT NOT NULL, last_used_at TEXT NOT NULL,
                          PRIMARY KEY (agent_id, workspace_id));
  `,
  `
  CREATE TABLE runtime_session (
    agent_id TEXT NOT NULL, workspace_id TEXT NOT NULL, runtime_id TEXT NOT NULL,
    provider_session_id TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT NOT NULL,
    PRIMARY KEY (agent_id, workspace_id, runtime_id));
  INSERT INTO runtime_session
    SELECT agent_id, workspace_id, '', provider_session_id, created_at, last_used_at FROM session;
  `,
  `
  ALTER TABLE run ADD COLUMN conversation_id TEXT;
  ALTER TABLE run ADD COLUMN context_snapshot_id TEXT;
  CREATE UNIQUE INDEX run_live_conversation ON run(conversation_id) WHERE outcome IN ('running','waiting_human') AND conversation_id IS NOT NULL;
  CREATE UNIQUE INDEX run_context_request ON run(context_snapshot_id) WHERE context_snapshot_id IS NOT NULL;
  `,
  `
  ALTER TABLE review ADD COLUMN verification TEXT;
  ALTER TABLE workspace ADD COLUMN origin TEXT;
  `,
  `ALTER TABLE workspace ADD COLUMN setup_phase TEXT;`,
  `ALTER TABLE run ADD COLUMN squad_scope TEXT;`,
  `
  DROP INDEX IF EXISTS run_live_agent;
  ALTER TABLE run ADD COLUMN channel_id TEXT;
  CREATE TABLE IF NOT EXISTS board_entry (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE NOT NULL,
    scope_type TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL,
    author_agent_id TEXT,
    author_run_id TEXT,
    task_id TEXT,
    refs TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS board_entry_scope ON board_entry(scope_type, scope_id, seq);
  CREATE TABLE IF NOT EXISTS board_claim (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    task_id TEXT,
    agent_id TEXT,
    channel_id TEXT,
    paths TEXT NOT NULL,
    claimed_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS board_claim_run ON board_claim(run_id);
  `,
  `ALTER TABLE runtime_session ADD COLUMN work_dir TEXT;`,
  `ALTER TABLE board_entry ADD COLUMN transition_json TEXT;
   CREATE INDEX board_entry_task ON board_entry(task_id,seq);`,
];

/**
 * Which live-run index a UNIQUE constraint error came from, if any. SQLite
 * names the column of a partial index ("run.task_id"), not the index.
 */
export function violatedLiveIndex(error: unknown): "task" | "conversation" | "request" | null {
  const message = error instanceof Error ? error.message : "";
  if (!message.includes("UNIQUE constraint failed")) return null;
  if (message.includes("run.task_id") || message.includes("run_live_task")) return "task";
  if (message.includes("run.conversation_id")) return "conversation";
  if (message.includes("run.context_snapshot_id")) return "request";
  return null;
}

export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 5000");
  // Runtime state is rebuildable; a torn last transaction after a power cut
  // costs nothing and NORMAL is what makes per-event writes affordable.
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
  migrate(db);
  return db;
}

/** Runs the migrations this database has not seen and records the new version. */
export function migrate(db: DatabaseSync): number {
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as
    { value?: string } | undefined;
  let version = Number(row?.value ?? 0);
  for (; version < MIGRATIONS.length; version++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[version]!);
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)").run(
        String(version + 1),
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return version;
}

export function setMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(key, value);
}

export function getMeta(db: DatabaseSync, key: string): string | null {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
    { value?: string } | undefined;
  return row?.value ?? null;
}
