import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { watchTree } from "./watcher.js";

/**
 * The watcher is a wake-up: what matters is that an edit anywhere under
 * `.work/` — a top-level index, a nested document, a file in a directory that
 * did not exist when watching began — names its path once.
 */

let repo: string;
let work: string;
let stop: (() => void) | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * FSEvents on macOS delivers the fixture's own creation events a little after
 * the watcher starts; wait them out and forget them so only the edit under
 * test is left.
 */
async function settle(paths: string[]): Promise<void> {
  await sleep(1000);
  paths.length = 0;
}

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "align-watch-")));
  work = join(repo, ".work");
  mkdirSync(join(work, "understanding"), { recursive: true });
  writeFileSync(join(work, "nodes.yaml"), "nodes: []\n");
  writeFileSync(join(work, "project.yaml"), "format: align-workflow/v1\n");
});

afterEach(() => {
  stop?.();
  stop = null;
  rmSync(repo, { recursive: true, force: true });
});

/** Paths reported so far, relative to `.work/`. */
function collect(): string[] {
  const paths: string[] = [];
  stop = watchTree(work, (path) => paths.push(relative(work, path)));
  return paths;
}

describe("watchTree", () => {
  it("reports a touched index file by its path", async () => {
    const paths = collect();
    await settle(paths);
    writeFileSync(join(work, "nodes.yaml"), "nodes:\n  - id: t-1\n");
    await sleep(700);

    expect(new Set(paths)).toEqual(new Set(["nodes.yaml"]));
  }, 10_000);

  it("sees a document written into a nested directory", async () => {
    const paths = collect();
    await settle(paths);
    writeFileSync(join(work, "understanding", "core.md"), "# 共同理解\n");
    await sleep(700);

    expect(paths).toContain(join("understanding", "core.md"));
    expect(paths.some((path) => path.startsWith("nodes"))).toBe(false);
  }, 10_000);

  it("follows into a directory created after watching began", async () => {
    const paths = collect();
    await settle(paths);
    mkdirSync(join(work, "canvas"));
    await sleep(300);
    writeFileSync(join(work, "canvas", "flow.excalidraw.json"), "{}\n");
    await sleep(700);

    expect(paths).toContain(join("canvas", "flow.excalidraw.json"));
  }, 10_000);
});
