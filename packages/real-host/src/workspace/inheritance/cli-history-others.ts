import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  DAY,
  askText,
  edges,
  lastTimestamp,
  rec,
  same,
  type HistoryQuery,
  type SessionDigest,
} from "./cli-history.js";
import { oneLine } from "./redact.js";

/**
 * Read-only history readers for the CLIs whose conversations are not Claude Code
 * or Codex transcripts. Each reads only the CLI's own state directory, keeps only
 * sessions recorded against this repository, and yields titles and the person's
 * own asks. A CLI is never started, and nothing is written (SQLite is opened
 * read-only).
 */

const recent = (q: HistoryQuery, at: number) => (q.now ?? Date.now()) - at <= q.maxAgeDays * DAY;

function digest(
  tool: string,
  id: string,
  title: string,
  all: readonly string[],
  lastAt: string,
): SessionDigest | null {
  const asks = [...new Set(all)];
  const first = asks[0] ?? "";
  if (!first) return null; // a session the person never spoke in is not a conversation
  return {
    tool,
    id,
    title: oneLine(title || first, 90),
    firstAsk: oneLine(first, 160),
    lastAsks: asks
      .slice(-2)
      .filter((ask) => ask !== first)
      .map((ask) => oneLine(ask, 200)),
    lastAt,
  };
}

/** OpenCode: `<data>/opencode.db` (SQLite). A session is ours when its `directory` is the repository. */
export async function opencodeSessions(q: HistoryQuery): Promise<SessionDigest[]> {
  const file = join(q.opencodeDir, "opencode.db");
  if (!(await stat(file).catch(() => null))) return [];
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const since = (q.now ?? Date.now()) - q.maxAgeDays * DAY;
    const sessions = db
      .prepare(
        `SELECT id, title, directory, time_updated AS at FROM session
         WHERE parent_id IS NULL AND time_updated >= ? ORDER BY time_updated DESC LIMIT 400`,
      )
      .all(since) as { id: string; title: string; directory: string; at: number }[];
    const asksIn = (order: "ASC" | "DESC", n: number) =>
      db!.prepare(
        `SELECT json_extract(p.data, '$.text') AS text FROM part p
         JOIN message m ON m.id = p.message_id
         WHERE p.session_id = ? AND json_extract(m.data, '$.role') = 'user'
           AND json_extract(p.data, '$.type') = 'text'
         ORDER BY p.time_created ${order} LIMIT ${n}`,
      );
    const firstAsks = asksIn("ASC", 3);
    const lastAsks = asksIn("DESC", 4);
    const out: SessionDigest[] = [];
    for (const session of sessions) {
      if (out.length >= q.limit) break;
      if (!(await same(session.directory, q.root))) continue;
      const texts = [
        ...(firstAsks.all(session.id) as { text: unknown }[]),
        ...(lastAsks.all(session.id) as { text: unknown }[]).reverse(),
      ]
        .map((row) => askText(row.text))
        .filter(Boolean);
      const title = /^New session - /.test(session.title) ? "" : session.title;
      const item = digest("opencode", session.id, title, texts, new Date(session.at).toISOString());
      if (item) out.push(item);
    }
    return out;
  } catch {
    return [];
  } finally {
    try {
      db?.close();
    } catch {
      /* already closed */
    }
  }
}

/** Gemini CLI folders under `~/.gemini/tmp/` are named by the slug in `projects.json`, or by the SHA-256 of the path. */
async function geminiChatDirs(q: HistoryQuery): Promise<string[]> {
  const names = new Set<string>([createHash("sha256").update(q.root).digest("hex")]);
  try {
    const projects = rec(
      rec(JSON.parse(await readFile(join(q.geminiDir, "projects.json"), "utf8"))).projects,
    );
    for (const [path, slug] of Object.entries(projects))
      if (typeof slug === "string" && (await same(path, q.root))) names.add(slug);
  } catch {
    /* no registry: the hash folder is still tried */
  }
  return [...names].map((name) => join(q.geminiDir, "tmp", name, "chats"));
}

const geminiAsks = (records: readonly unknown[]): string[] =>
  records.flatMap((record) => {
    const r = rec(record);
    const text = r.type === "user" ? askText(r.content) : "";
    return text ? [text] : [];
  });

/**
 * Gemini CLI: `~/.gemini/tmp/<project>/chats/session-*.jsonl` (a metadata line, then one
 * record per message) or the older single-document `session-*.json`.
 */
export async function geminiSessions(q: HistoryQuery): Promise<SessionDigest[]> {
  const files: { path: string; mtime: number }[] = [];
  for (const dir of await geminiChatDirs(q))
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      if (!/^session-.*\.jsonl?$/.test(name)) continue;
      const mtime = (await stat(join(dir, name)).catch(() => null))?.mtimeMs ?? 0;
      if (mtime && recent(q, mtime)) files.push({ path: join(dir, name), mtime });
    }
  files.sort((a, b) => b.mtime - a.mtime);
  const out: SessionDigest[] = [];
  for (const file of files.slice(0, q.limit * 2)) {
    if (out.length >= q.limit) break;
    let meta: Record<string, unknown> = {};
    let records: unknown[] = [];
    if (file.path.endsWith(".jsonl")) {
      const read = await edges(file.path);
      if (!read) continue;
      records = [...read.head, ...read.tail];
      meta = rec(read.head[0]);
    } else {
      try {
        const raw = await readFile(file.path, "utf8");
        if (raw.length > 4_000_000) continue;
        meta = rec(JSON.parse(raw));
        records = Array.isArray(meta.messages) ? (meta.messages as unknown[]) : [];
      } catch {
        continue;
      }
    }
    if (meta.kind === "subagent") continue;
    const id = String(
      meta.sessionId ??
        file.path
          .split("/")
          .pop()
          ?.replace(/\.jsonl?$/, ""),
    );
    const item = digest(
      "gemini",
      id,
      "",
      geminiAsks(records),
      lastTimestamp(records) ||
        String(meta.lastUpdated ?? "") ||
        new Date(file.mtime).toISOString(),
    );
    if (item) out.push(item);
  }
  return out;
}

/** Kiro: each session folder under `~/.kiro/sessions/<workspace>/` has a `session.json` naming the workspace and a `messages.jsonl` holding the turns. */
export async function kiroSessions(q: HistoryQuery): Promise<SessionDigest[]> {
  const base = join(q.kiroDir, "sessions");
  const found: { dir: string; title: string; at: number }[] = [];
  let looked = 0;
  for (const group of await readdir(base).catch(() => [] as string[]))
    for (const name of await readdir(join(base, group)).catch(() => [] as string[])) {
      if (!name.startsWith("sess_") || ++looked > 600) continue;
      const dir = join(base, group, name);
      try {
        const meta = rec(JSON.parse(await readFile(join(dir, "session.json"), "utf8")));
        const paths = Array.isArray(meta.workspacePaths) ? meta.workspacePaths : [];
        let ours = false;
        for (const path of paths)
          if (typeof path === "string" && (await same(path, q.root))) ours = true;
        const at = Date.parse(String(meta.lastModifiedAt ?? ""));
        if (!ours || !Number.isFinite(at) || !recent(q, at)) continue;
        found.push({
          dir,
          at,
          title: /^New Session$/i.test(String(meta.title)) ? "" : String(meta.title ?? ""),
        });
      } catch {
        /* not a readable session */
      }
    }
  found.sort((a, b) => b.at - a.at);
  const out: SessionDigest[] = [];
  for (const session of found.slice(0, q.limit * 2)) {
    if (out.length >= q.limit) break;
    const read = await edges(join(session.dir, "messages.jsonl"));
    if (!read) continue;
    const asks = [...read.head, ...read.tail].flatMap((line) => {
      const payload = rec(rec(line).payload);
      const text = payload.type === "user" ? askText(payload.content) : "";
      return text ? [text] : [];
    });
    const item = digest(
      "kiro",
      session.dir
        .split("/")
        .pop()!
        .replace(/^sess_/, ""),
      session.title,
      asks,
      new Date(session.at).toISOString(),
    );
    if (item) out.push(item);
  }
  return out;
}
