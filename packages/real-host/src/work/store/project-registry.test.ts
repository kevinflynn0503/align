import {
  mkdirSync,
  mkdtempSync,
  existsSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import {
  STATE_ENTRIES,
  knownProjectRoots,
  migrateStateLayout,
  readRecents,
  registerProject,
  unlistProject,
} from "./project-registry.js";

let box: string;
let stateDir: string;

beforeEach(() => {
  box = realpathSync(mkdtempSync(join(tmpdir(), "align-registry-")));
  stateDir = join(box, "state");
  mkdirSync(stateDir);
});
afterEach(() => rmSync(box, { recursive: true, force: true }));

const repo = (name: string) => {
  const dir = join(box, name);
  mkdirSync(dir);
  return dir;
};

it("folds recent.json into the registry once and removes obsolete leftovers", async () => {
  const a = repo("a");
  writeFileSync(
    join(stateDir, "recent.json"),
    JSON.stringify([
      {
        repoRoot: a,
        name: "A",
        lastOpenedAt: "2026-01-01T00:00:00.000Z",
        addedAt: "2026-01-01T00:00:00.000Z",
      },
    ]),
  );
  mkdirSync(join(stateDir, "multica-workspaces"));
  for (const entry of STATE_ENTRIES.filter((e) => !e.includes(".") && e !== "layout")) {
    mkdirSync(join(stateDir, entry), { recursive: true });
  }

  await migrateStateLayout(stateDir);

  expect(await readRecents(stateDir)).toEqual([
    {
      repoRoot: a,
      name: "A",
      lastOpenedAt: "2026-01-01T00:00:00.000Z",
      addedAt: "2026-01-01T00:00:00.000Z",
    },
  ]);
  expect(existsSync(join(stateDir, "recent.json"))).toBe(false);
  expect(existsSync(join(stateDir, "multica-workspaces"))).toBe(false);
  expect(readdirSync(stateDir)).toEqual(expect.arrayContaining(["projects", "skills", "bin"]));
});

it("hides a forgotten project from recents but still knows it, and reopening lists it again", async () => {
  const a = repo("a");
  await registerProject(stateDir, a, "A");
  await unlistProject(stateDir, a);
  expect(await readRecents(stateDir)).toEqual([]);
  expect(await knownProjectRoots(stateDir)).toEqual([a]);
  await registerProject(stateDir, a, "A");
  expect((await readRecents(stateDir)).map((p) => p.repoRoot)).toEqual([a]);
});

it("counts a symlinked path and its real path as one project", async () => {
  const a = repo("a");
  const link = join(box, "link");
  symlinkSync(a, link);
  await registerProject(stateDir, link, "A");
  await registerProject(stateDir, a, "A");
  expect((await readRecents(stateDir)).map((p) => p.repoRoot)).toEqual([a]);
  await unlistProject(stateDir, link);
  expect(await readRecents(stateDir)).toEqual([]);
});

it("keeps when a project was first added when it is opened again", async () => {
  const a = join(box, "a");
  const b = join(box, "b");
  mkdirSync(a);
  mkdirSync(b);
  await registerProject(stateDir, a, "A", "2026-01-01T00:00:00.000Z");
  await registerProject(stateDir, b, "B", "2026-01-02T00:00:00.000Z");
  await registerProject(stateDir, a, "A", "2026-01-03T00:00:00.000Z");

  const byName = new Map((await readRecents(stateDir)).map((r) => [r.name, r]));
  expect(byName.get("A")?.addedAt).toBe("2026-01-01T00:00:00.000Z");
  expect(byName.get("A")?.lastOpenedAt).toBe("2026-01-03T00:00:00.000Z");
  expect(byName.get("B")?.addedAt).toBe("2026-01-02T00:00:00.000Z");
});
