import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { RUNTIME_MARKER_DIR, excludeFromStatus } from "./git.js";

let repo: string;
afterEach(() => rmSync(repo, { recursive: true, force: true }));

it("keeps the runtime's marker directory out of the repository's status, once", async () => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "align-exclude-")));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  mkdirSync(join(repo, RUNTIME_MARKER_DIR));
  writeFileSync(join(repo, RUNTIME_MARKER_DIR, "marker.json"), "{}");

  await excludeFromStatus(repo, RUNTIME_MARKER_DIR);
  await excludeFromStatus(repo, RUNTIME_MARKER_DIR);

  expect(execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" })).toBe("");
  const exclude = readFileSync(join(repo, ".git/info/exclude"), "utf8");
  expect(exclude.split("\n").filter((line) => line === `/${RUNTIME_MARKER_DIR}/`)).toHaveLength(1);
});
