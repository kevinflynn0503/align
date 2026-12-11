import { projectStateDir } from "@align/real-host";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { discover } from "./client.js";

/**
 * A Host serves several repositories and runs a bridge for each, so a
 * person's `align` has to reach the one belonging to the repository the
 * command was typed in (docs/product/32 §7).
 */

let dir: string;
let stateDir: string;

const repoAt = (name: string): string => {
  const repo = join(dir, name);
  mkdirSync(repo, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
  return repo;
};

const publish = (file: string, repoRoot: string, port: number): void => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify({
      url: `http://127.0.0.1:${port}`,
      userToken: `token-${port}`,
      repoRoot,
      pid: process.pid,
      startedAt: new Date().toISOString(),
    }),
  );
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "align-cli-bridge-"));
  stateDir = join(dir, "state");
  mkdirSync(stateDir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("finding the bridge", () => {
  it("never falls back to another repository when cwd is a Git repository", () => {
    const alpha = repoAt("alpha");
    const beta = repoAt("beta");
    publish(join(projectStateDir(stateDir, alpha), "bridge.json"), alpha, 4001);
    publish(join(stateDir, "bridge.json"), alpha, 4001);
    expect(discover({ ALIGN_STATE_DIR: stateDir }, beta)).toBeNull();
    expect(discover({ ALIGN_STATE_DIR: stateDir }, alpha)?.url).toBe("http://127.0.0.1:4001");
  });

  it("picks the bridge of the repository the command is run inside", () => {
    const alpha = repoAt("alpha");
    const beta = repoAt("beta");
    publish(join(projectStateDir(stateDir, alpha), "bridge.json"), alpha, 4001);
    publish(join(projectStateDir(stateDir, beta), "bridge.json"), beta, 4002);
    const env = { ALIGN_STATE_DIR: stateDir };

    const deep = join(beta, "src", "nested");
    mkdirSync(deep, { recursive: true });

    expect(discover(env, alpha)).toMatchObject({
      url: "http://127.0.0.1:4001",
      token: "token-4001",
    });
    expect(discover(env, deep)).toMatchObject({ url: "http://127.0.0.1:4002" });
  });

  it("still reads the single file an older Host published", () => {
    publish(join(stateDir, "bridge.json"), join(dir, "gone"), 4003);
    expect(discover({ ALIGN_STATE_DIR: stateDir }, dir)).toMatchObject({
      url: "http://127.0.0.1:4003",
      source: "bridge.json",
    });
  });

  it("prefers the Run's own credentials over any file", () => {
    publish(join(stateDir, "bridge.json"), dir, 4004);
    const env = {
      ALIGN_STATE_DIR: stateDir,
      ALIGN_BRIDGE_URL: "http://127.0.0.1:4005",
      ALIGN_TOKEN: "run-token",
      ALIGN_RUN: "run-1",
    };
    expect(discover(env, dir)).toEqual({
      url: "http://127.0.0.1:4005",
      token: "run-token",
      source: "env",
      runId: "run-1",
    });
  });

  it("answers with nothing when two repositories are open and none is ours", () => {
    const alpha = repoAt("alpha");
    const beta = repoAt("beta");
    publish(join(projectStateDir(stateDir, alpha), "bridge.json"), alpha, 4006);
    publish(join(projectStateDir(stateDir, beta), "bridge.json"), beta, 4007);
    expect(discover({ ALIGN_STATE_DIR: stateDir }, tmpdir())).toBeNull();
  });
});
