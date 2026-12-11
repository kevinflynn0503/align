import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";

import { claudeProjectDir, type HistoryQuery } from "./cli-history.js";
import { historyDirs, repoConversations } from "./history-sources.js";

let home: string;
const repo = "/work/the-repo";
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "align-history-"));
});
afterEach(() => rm(home, { recursive: true, force: true }));

const query = (): HistoryQuery => ({
  root: repo,
  ...historyDirs(home, {}),
  limit: 10,
  maxAgeDays: 90,
  now: Date.parse("2026-12-10T00:00:00Z"),
});
const put = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};
const jsonl = (...lines: unknown[]) => `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;

async function seedClaude(cwd: string) {
  await put(
    join(home, ".claude", "projects", claudeProjectDir(repo), "a.jsonl"),
    jsonl({
      type: "user",
      cwd,
      timestamp: "2026-12-09T10:00:00Z",
      message: { content: "fix the build" },
    }),
  );
}
async function seedCodex(cwd: string) {
  await put(
    join(home, ".codex", "sessions", "2026", "12", "09", "rollout-1.jsonl"),
    jsonl(
      { type: "session_meta", payload: { id: "c1", cwd, timestamp: "2026-12-09T09:00:00Z" } },
      {
        type: "response_item",
        timestamp: "2026-12-09T09:01:00Z",
        payload: { type: "message", role: "user", content: [{ text: "add dark mode" }] },
      },
    ),
  );
}
function seedOpencode(directory: string, askText: string | null) {
  const dir = join(home, ".local", "share", "opencode");
  return mkdir(dir, { recursive: true }).then(() => {
    const db = new DatabaseSync(join(dir, "opencode.db"));
    db.exec(`CREATE TABLE session (id TEXT, parent_id TEXT, directory TEXT, title TEXT, time_updated INTEGER);
      CREATE TABLE message (id TEXT, session_id TEXT, data TEXT);
      CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);`);
    const at = Date.parse("2026-12-09T08:00:00Z");
    db.prepare("INSERT INTO session VALUES (?,?,?,?,?)").run(
      "s1",
      null,
      directory,
      "Fix login",
      at,
    );
    db.prepare("INSERT INTO session VALUES (?,?,?,?,?)").run("s2", "s1", directory, "child", at);
    if (askText) {
      db.prepare("INSERT INTO message VALUES (?,?,?)").run("m1", "s1", '{"role":"user"}');
      db.prepare("INSERT INTO part VALUES (?,?,?,?,?)").run(
        "p1",
        "m1",
        "s1",
        1,
        JSON.stringify({ type: "text", text: askText }),
      );
    }
    db.close();
  });
}
async function seedGemini() {
  const slug = "the-repo";
  await put(join(home, ".gemini", "projects.json"), JSON.stringify({ projects: { [repo]: slug } }));
  await put(
    join(home, ".gemini", "tmp", slug, "chats", "session-1.jsonl"),
    jsonl(
      {
        sessionId: "g1",
        startTime: "2026-12-08T00:00:00Z",
        lastUpdated: "2026-12-08T00:05:00Z",
        kind: "main",
      },
      {
        id: "1",
        timestamp: "2026-12-08T00:00:01Z",
        type: "user",
        content: [{ text: "<session_context>x" }],
      },
      {
        id: "2",
        timestamp: "2026-12-08T00:01:00Z",
        type: "user",
        content: [{ text: "review the API" }],
      },
    ),
  );
  const hash = createHash("sha256").update(repo).digest("hex");
  await put(
    join(home, ".gemini", "tmp", hash, "chats", "session-old.json"),
    JSON.stringify({
      sessionId: "g0",
      lastUpdated: "2026-12-07T00:00:00Z",
      messages: [{ type: "user", content: "old format ask" }],
    }),
  );
  // a session where the person never spoke is not a conversation
  await put(
    join(home, ".gemini", "tmp", slug, "chats", "session-empty.jsonl"),
    jsonl({ sessionId: "g2" }, { type: "user", content: [{ text: "<session_context>only" }] }),
  );
}
async function seedKiro(workspace: string) {
  const dir = join(home, ".kiro", "sessions", "ws1", "sess_k1");
  await put(
    join(dir, "session.json"),
    JSON.stringify({
      title: "Kiro task",
      workspacePaths: [workspace],
      lastModifiedAt: "2026-12-09T12:00:00Z",
    }),
  );
  await put(
    join(dir, "messages.jsonl"),
    jsonl(
      { payload: { type: "agent_note", content: "ctx" } },
      { payload: { type: "user", content: "wire up kiro" } },
    ),
  );
}

it("lists one entry per CLI that recorded conversations in this repository", async () => {
  await seedClaude(repo);
  await seedCodex(repo);
  await seedOpencode(repo, "ship the settings page");
  await seedGemini();
  await seedKiro(repo);
  const found = await repoConversations(query());
  expect(found.map((entry) => entry.tool).sort()).toEqual([
    "claude",
    "codex",
    "gemini",
    "kiro",
    "opencode",
  ]);
  expect(found.find((entry) => entry.tool === "gemini")?.count).toBe(2);
  expect(found.find((entry) => entry.tool === "opencode")?.count).toBe(1);
});

it("leaves out CLIs whose history belongs to another directory or holds no conversation", async () => {
  await seedClaude("/somewhere/else");
  await seedCodex("/somewhere/else");
  await seedOpencode("/somewhere/else", "other repo");
  await seedKiro("/somewhere/else");
  expect(await repoConversations(query())).toEqual([]);
  await rm(join(home, ".local"), { recursive: true });
  await seedOpencode(repo, null);
  expect(await repoConversations(query())).toEqual([]);
});

it("answers nothing, without throwing, when no CLI has left a state directory", async () => {
  expect(await repoConversations(query())).toEqual([]);
});

it("keeps conversations older than the age bound out", async () => {
  await seedKiro(repo);
  expect(await repoConversations({ ...query(), maxAgeDays: 0.1 })).toEqual([]);
});
