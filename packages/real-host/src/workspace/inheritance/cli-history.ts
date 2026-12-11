import { open, readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";

import { oneLine } from "./redact.js";

/**
 * Read-only digests of the conversations a person had with local coding CLIs in
 * this repository. Only the head and tail of each transcript is read, only
 * sessions whose own `cwd` is the repository count, and only titles and the
 * person's own asks come out, cut short and passed through `redact`. Nothing
 * here writes, and nothing is copied into the repository.
 */

export interface SessionDigest {
  /** Catalog key of the CLI (`HISTORY_SOURCES` in the contracts). */
  readonly tool: string;
  readonly id: string;
  readonly title: string;
  readonly firstAsk: string;
  /** The person's last asks, oldest first: where the session was left. */
  readonly lastAsks: readonly string[];
  readonly lastAt: string;
}

export const EDGE = 96 * 1024;
export const DAY = 86_400_000;

/** Claude Code's folder name for a working directory: every character outside [A-Za-z0-9] becomes `-`. */
export const claudeProjectDir = (root: string): string => root.replace(/[^a-zA-Z0-9]/g, "-");

export async function edges(path: string): Promise<{ head: unknown[]; tail: unknown[] } | null> {
  let handle;
  try {
    handle = await open(path, "r");
    const { size } = await handle.stat();
    const read = async (position: number, length: number) => {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle!.read(buffer, 0, length, position);
      return buffer.subarray(0, bytesRead).toString("utf8");
    };
    const parse = (text: string, dropFirst: boolean, dropLast: boolean): unknown[] => {
      const lines = text.split("\n");
      if (dropFirst) lines.shift();
      if (dropLast) lines.pop();
      return lines.flatMap((line) => {
        try {
          return line.trim() ? [JSON.parse(line) as unknown] : [];
        } catch {
          return [];
        }
      });
    };
    const head = await read(0, Math.min(size, EDGE));
    if (size <= EDGE) return { head: parse(head, false, false), tail: [] };
    const tail = await read(Math.max(EDGE, size - EDGE), Math.min(EDGE, size - EDGE));
    return { head: parse(head, false, true), tail: parse(tail, true, false) };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

export const rec = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

/** Text of a person's turn, or "" for tool results, injected context and slash-command plumbing. */
export function askText(content: unknown): string {
  const parts = typeof content === "string" ? [content] : Array.isArray(content) ? content : [];
  const text = parts
    .map((part) => (typeof part === "string" ? part : String(rec(part).text ?? "")))
    .join(" ")
    .trim();
  if (!text || /^(<|#\s*AGENTS\.md|Caveat:|\[Request interrupted|\[Image:)/.test(text)) return "";
  return text;
}

export const same = async (a: string, b: string): Promise<boolean> =>
  a === b || (await realpath(a).catch(() => a)) === (await realpath(b).catch(() => b));

function claudeAsks(lines: readonly unknown[]): string[] {
  return lines.flatMap((line) => {
    const r = rec(line);
    if (r.type !== "user" || r.isMeta === true) return [];
    const text = askText(rec(r.message).content);
    return text ? [text] : [];
  });
}

function codexAsks(lines: readonly unknown[]): string[] {
  return lines.flatMap((line) => {
    const r = rec(line),
      p = rec(r.payload);
    if (r.type === "response_item" && p.type === "message" && p.role === "user") {
      const text = askText(p.content);
      return text ? [text] : [];
    }
    return [];
  });
}

export const lastTimestamp = (lines: readonly unknown[]): string => {
  for (let i = lines.length - 1; i >= 0; i--) {
    const at = rec(lines[i]).timestamp;
    if (typeof at === "string") return at;
  }
  return "";
};

export interface HistoryQuery {
  readonly root: string;
  /** The CLI's own state directory: `$CLAUDE_CONFIG_DIR` or `~/.claude`; `$CODEX_HOME` or `~/.codex`. */
  readonly claudeDir: string;
  readonly codexDir: string;
  /** `$XDG_DATA_HOME/opencode` or `~/.local/share/opencode`. */
  readonly opencodeDir: string;
  /** `~/.gemini`. */
  readonly geminiDir: string;
  /** `~/.kiro`. */
  readonly kiroDir: string;
  readonly limit: number;
  readonly maxAgeDays: number;
  readonly now?: number;
}

/** Claude Code: `~/.claude/projects/<encoded cwd>/*.jsonl`, newest first. */
export async function claudeSessions(q: HistoryQuery): Promise<SessionDigest[]> {
  const dir = join(q.claudeDir, "projects", claudeProjectDir(q.root));
  const names = await readdir(dir).catch(() => [] as string[]);
  const files = (
    await Promise.all(
      names
        .filter((name) => name.endsWith(".jsonl"))
        .map(async (name) => ({
          name,
          mtime: (await stat(join(dir, name)).catch(() => null))?.mtimeMs ?? 0,
        })),
    )
  )
    .filter((f) => f.mtime && (q.now ?? Date.now()) - f.mtime <= q.maxAgeDays * DAY)
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, q.limit);
  const out: SessionDigest[] = [];
  for (const file of files) {
    const read = await edges(join(dir, file.name));
    if (!read) continue;
    const all = [...read.head, ...read.tail];
    const cwd = all.map((l) => rec(l).cwd).find((c): c is string => typeof c === "string");
    if (cwd && !(await same(cwd, q.root))) continue;
    const titled = all
      .map((l) => rec(l))
      .reverse()
      .find(
        (r) =>
          typeof r.customTitle === "string" ||
          typeof r.aiTitle === "string" ||
          typeof r.summary === "string",
      );
    const first = claudeAsks(read.head)[0] ?? "";
    const lastAsks = claudeAsks(read.tail.length ? read.tail : read.head)
      .slice(-2)
      .filter((ask) => ask !== first);
    out.push({
      tool: "claude",
      id: file.name.replace(/\.jsonl$/, ""),
      title: oneLine(
        String(titled?.customTitle ?? titled?.aiTitle ?? titled?.summary ?? first),
        90,
      ),
      firstAsk: oneLine(first, 160),
      lastAsks: lastAsks.map((ask) => oneLine(ask, 200)),
      lastAt: lastTimestamp(all) || new Date(file.mtime).toISOString(),
    });
  }
  return out;
}

/** Codex: `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`; a session is ours when its `session_meta` cwd is the repository. */
export async function codexSessions(q: HistoryQuery): Promise<SessionDigest[]> {
  const base = join(q.codexDir, "sessions");
  const newest = async (dir: string) =>
    (await readdir(dir).catch(() => [] as string[])).sort().reverse();
  const out: SessionDigest[] = [];
  let looked = 0;
  const oldest = (q.now ?? Date.now()) - q.maxAgeDays * DAY;
  for (const year of await newest(base))
    for (const month of await newest(join(base, year)))
      for (const day of await newest(join(base, year, month))) {
        if (Date.parse(`${year}-${month}-${day}T23:59:59Z`) < oldest) return out;
        for (const name of await newest(join(base, year, month, day))) {
          if (!name.startsWith("rollout-") || !name.endsWith(".jsonl")) continue;
          if (out.length >= q.limit || ++looked > 800) return out;
          const read = await edges(join(base, year, month, day, name));
          const meta = rec(rec(read?.head[0]).payload);
          if (!read || typeof meta.cwd !== "string" || !(await same(meta.cwd, q.root))) continue;
          const asks = codexAsks(read.head);
          const lastAsks = codexAsks(read.tail.length ? read.tail : read.head)
            .slice(-2)
            .filter((ask) => ask !== asks[0]);
          out.push({
            tool: "codex",
            id: String(meta.id ?? name.replace(/\.jsonl$/, "")),
            title: oneLine(asks[0] ?? "", 90),
            firstAsk: oneLine(asks[0] ?? "", 160),
            lastAsks: lastAsks.map((ask) => oneLine(ask, 200)),
            lastAt: lastTimestamp([...read.head, ...read.tail]) || String(meta.timestamp ?? ""),
          });
        }
      }
  return out;
}

export interface WorkingDirectory {
  readonly tool: "claude" | "codex";
  readonly cwd: string;
  /** Modification time of the newest transcript that ran there, epoch ms. */
  readonly lastAt: number;
}

export interface DirectoryScan {
  readonly claudeDir: string;
  readonly codexDir: string;
  readonly maxAgeDays?: number;
  /** Upper bound on transcript files opened per CLI. */
  readonly maxFiles?: number;
  readonly now?: number;
}

/** The first line of a transcript, read from at most its first 64 KB. */
async function firstRecord(path: string): Promise<Record<string, unknown> | null> {
  let handle;
  try {
    handle = await open(path, "r");
    const buffer = Buffer.alloc(64 * 1024);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const line = buffer.subarray(0, bytesRead).toString("utf8").split("\n")[0] ?? "";
    return rec(JSON.parse(line));
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** The `cwd` recorded in the first few lines of a Claude Code transcript. */
async function claudeCwd(path: string): Promise<string | null> {
  let handle;
  try {
    handle = await open(path, "r");
    const buffer = Buffer.alloc(32 * 1024);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    for (const line of buffer.subarray(0, bytesRead).toString("utf8").split("\n")) {
      try {
        const cwd = rec(JSON.parse(line)).cwd;
        if (typeof cwd === "string") return cwd;
      } catch {
        /* a truncated or non-JSON line */
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/**
 * Every distinct working directory recorded by the local Claude Code and Codex
 * transcripts, with when it was last used. Reads only the head of a bounded number
 * of files and their mtimes; never starts a CLI.
 */
export async function workingDirectories(q: DirectoryScan): Promise<WorkingDirectory[]> {
  const maxFiles = q.maxFiles ?? 300;
  const oldest = (q.now ?? Date.now()) - (q.maxAgeDays ?? 180) * DAY;
  const found = new Map<string, WorkingDirectory>();
  const note = (tool: WorkingDirectory["tool"], cwd: string, lastAt: number) => {
    const key = `${tool}\0${cwd}`;
    if ((found.get(key)?.lastAt ?? -1) < lastAt) found.set(key, { tool, cwd, lastAt });
  };

  // Claude Code: one folder per directory; the newest transcript tells where and when.
  const projects = join(q.claudeDir, "projects");
  const folders = (
    await Promise.all(
      (await readdir(projects).catch(() => [] as string[])).map(async (name) => ({
        name,
        mtime: (await stat(join(projects, name)).catch(() => null))?.mtimeMs ?? 0,
      })),
    )
  )
    .filter((f) => f.mtime >= oldest)
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, maxFiles);
  await Promise.all(
    folders.map(async (folder) => {
      const dir = join(projects, folder.name);
      const files = (
        await Promise.all(
          (await readdir(dir).catch(() => [] as string[]))
            .filter((name) => name.endsWith(".jsonl"))
            .slice(0, 200)
            .map(async (name) => ({
              name,
              mtime: (await stat(join(dir, name)).catch(() => null))?.mtimeMs ?? 0,
            })),
        )
      )
        .filter((f) => f.mtime)
        .sort((a, b) => b.mtime - a.mtime);
      for (const file of files.slice(0, 3)) {
        const cwd = await claudeCwd(join(dir, file.name));
        if (cwd) return note("claude", cwd, files[0]!.mtime);
      }
    }),
  );

  // Codex: dated folders, newest first; `session_meta` is the first line.
  const base = join(q.codexDir, "sessions");
  const newest = async (dir: string) =>
    (await readdir(dir).catch(() => [] as string[])).sort().reverse();
  let looked = 0;
  scan: for (const year of await newest(base))
    for (const month of await newest(join(base, year)))
      for (const day of await newest(join(base, year, month))) {
        if (Date.parse(`${year}-${month}-${day}T23:59:59Z`) < oldest) break scan;
        for (const name of await newest(join(base, year, month, day))) {
          if (!name.startsWith("rollout-") || !name.endsWith(".jsonl")) continue;
          if (++looked > maxFiles) break scan;
          const path = join(base, year, month, day, name);
          const meta = rec((await firstRecord(path))?.payload);
          if (typeof meta.cwd !== "string") continue;
          note("codex", meta.cwd, (await stat(path).catch(() => null))?.mtimeMs ?? 0);
        }
      }
  return [...found.values()];
}
