import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { readFrontDesk, writeFrontDesk } from "../platform/front-desk.js";
import { registerProject } from "../work/store/project-registry.js";
import { suggestRepositories } from "./suggested-repositories.js";

let box: string;
let home: string;
let state: string;
const saved = { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME };

beforeEach(() => {
  box = realpathSync(mkdtempSync(join(tmpdir(), "align-suggest-")));
  home = join(box, "home");
  state = join(box, "state");
  mkdirSync(home);
  mkdirSync(state);
  delete process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CODEX_HOME;
});
afterEach(() => {
  rmSync(box, { recursive: true, force: true });
  for (const [key, value] of [
    ["CLAUDE_CONFIG_DIR", saved.claude],
    ["CODEX_HOME", saved.codex],
  ] as const)
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
});

const repo = (name: string, git = true) => {
  const dir = join(box, name);
  mkdirSync(dir, { recursive: true });
  if (git) mkdirSync(join(dir, ".git"));
  return dir;
};
const at = (path: string, daysAgo: number) => {
  const time = new Date(Date.now() - daysAgo * 86_400_000);
  utimesSync(path, time, time);
};
const claudeSession = (cwd: string, daysAgo: number) => {
  const dir = join(home, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "s1.jsonl");
  writeFileSync(file, `${JSON.stringify({ type: "user", cwd })}\n`);
  at(file, daysAgo);
};
const codexSession = (cwd: string, daysAgo: number) => {
  const when = new Date(Date.now() - daysAgo * 86_400_000);
  const [y, m, d] = when.toISOString().slice(0, 10).split("-") as [string, string, string];
  const dir = join(home, ".codex", "sessions", y, m, d);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `rollout-${cwd.length}-${daysAgo}.jsonl`);
  writeFileSync(file, `${JSON.stringify({ type: "session_meta", payload: { id: "x", cwd } })}\n`);
  at(file, daysAgo);
};

it("suggests git repositories from Claude and Codex history, newest first", async () => {
  const a = repo("alpha"),
    b = repo("beta"),
    c = repo("gamma");
  claudeSession(a, 5);
  codexSession(a, 1);
  claudeSession(b, 3);
  codexSession(c, 2);
  claudeSession(repo("plain", false), 0);
  claudeSession(join(box, "vanished"), 0);
  const result = await suggestRepositories(state, 5, home);
  expect(result.map((r) => r.repoRoot)).toEqual([a, c, b]);
  expect(result[0]).toMatchObject({ name: "alpha", runtimes: ["claude", "codex"] });
  expect(result[1]?.runtimes).toEqual(["codex"]);
});

it("resolves a subdirectory to its repository, drops registered ones and honours the limit", async () => {
  const a = repo("alpha"),
    b = repo("beta"),
    c = repo("gamma");
  mkdirSync(join(a, "packages", "x"), { recursive: true });
  claudeSession(join(a, "packages", "x"), 1);
  claudeSession(b, 2);
  claudeSession(c, 3);
  await registerProject(state, b, "beta");
  expect((await suggestRepositories(state, 5, home)).map((r) => r.repoRoot)).toEqual([a, c]);
  expect((await suggestRepositories(state, 1, home)).map((r) => r.repoRoot)).toEqual([a]);
});

it("is empty when no CLI has left history", async () => {
  expect(await suggestRepositories(state, 5, home)).toEqual([]);
});

it("saves and reads the front desk, and refuses an unknown runtime", async () => {
  expect(await readFrontDesk(state)).toBeNull();
  await writeFrontDesk(state, { runtime: "claude", model: " opus ", effort: "", name: " Ada " });
  expect(await readFrontDesk(state)).toEqual({
    runtime: "claude",
    model: "opus",
    effort: "",
    name: "Ada",
  });
  await expect(writeFrontDesk(state, { runtime: "nope", model: "", effort: "" })).rejects.toThrow(
    /unknown runtime/,
  );
  expect((await readFrontDesk(state))?.runtime).toBe("claude");
});
