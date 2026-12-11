import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";
import { SkillLibrary } from "./library.js";

const roots: string[] = [];
const git = promisify(execFile);
const temp = async () => {
  const root = await mkdtemp(join(tmpdir(), "align-skill-library-"));
  roots.push(root);
  return root;
};
afterEach(async () => {
  for (const root of roots.splice(0))
    await import("node:fs/promises").then(({ rm }) => rm(root, { recursive: true, force: true }));
});
const put = async (root: string, name: string, body = "hello") => {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: Test ${name}\n---\n\n${body}\n`,
  );
  return dir;
};

it("imports a local directory as a safe snapshot and atomically records its lock", async () => {
  const root = await temp();
  const source = await put(root, "demo");
  await writeFile(join(source, "notes.txt"), "notes");
  const library = new SkillLibrary(join(root, "state"));
  const item = await library.addSkill(source);
  expect((await library.addSkill(source)).sha).toBe(item.sha);
  await writeFile(join(source, "notes.txt"), "different");
  await expect(library.addSkill(source)).rejects.toThrow(/preview and apply/);
  expect((await library.skillFile("demo", "notes.txt")).toString()).toBe("notes");
  const elsewhere = join(root, "elsewhere");
  await mkdir(elsewhere);
  await writeFile(join(elsewhere, "SKILL.md"), await library.skillFile("demo", "SKILL.md"));
  await writeFile(join(elsewhere, "notes.txt"), "notes");
  await expect(library.addSkill(elsewhere)).rejects.toThrow(/preview and apply/);
  expect(item.name).toBe("demo");
  expect(item.files).toEqual(["SKILL.md", "notes.txt"]);
  const lock = JSON.parse(await readFile(join(root, "state/skills.lock.json"), "utf8"));
  expect(lock.skills.demo.contentHash).toMatch(/^[a-f0-9]{64}$/);
  expect(lock.skills.demo.source.path).toBe(source);
  expect((await library.skillFile("demo", "SKILL.md")).toString()).toContain(
    "description: Test demo",
  );
});

it("previews and applies an update by the preview sha, preserving file diffs", async () => {
  const root = await temp();
  const source = await put(root, "demo", "old");
  const library = new SkillLibrary(join(root, "state"));
  await library.addSkill(source);
  await writeFile(
    join(source, "SKILL.md"),
    "---\nname: demo\ndescription: Test demo\n---\n\nnew\n",
  );
  await writeFile(join(source, "added.txt"), "added");
  const preview = await library.previewSkillUpdate("demo", source);
  expect(preview.changed).toEqual(["SKILL.md"]);
  expect(preview.added).toEqual(["added.txt"]);
  await library.applySkillUpdate("demo", preview.incoming.sha);
  expect((await library.skillFile("demo", "SKILL.md")).toString()).toContain("new");
  expect(existsSync(join(root, "state/skills/demo/added.txt"))).toBe(true);
});

it("rejects traversal and bound removal, and refuses symlink escapes", async () => {
  const root = await temp();
  const source = await put(root, "demo");
  const outside = await put(root, "outside");
  const library = new SkillLibrary(join(root, "state"));
  await library.addSkill(source);
  await expect(library.removeSkill("demo", ["agent-1"])).rejects.toThrow(/agent-1/);
  await expect(library.skillFile("demo", "../outside/SKILL.md")).rejects.toThrow(/leaves/);
  await symlink(join(outside, "SKILL.md"), join(root, "state/skills/demo/escape.md"));
  await expect(library.skillFile("demo", "escape.md")).rejects.toThrow(/leaves/);
});

it("accepts a nonconforming agentskills name with a warning", async () => {
  const root = await temp();
  const source = join(root, "source");
  await mkdir(source);
  await writeFile(
    join(source, "SKILL.md"),
    "---\nname: bad name\ndescription: still loadable\n---\nbody\n",
  );
  const item = await new SkillLibrary(join(root, "state")).addSkill(source);
  expect(item.name).toBe("bad name");
  expect(item.warnings?.length).toBeGreaterThan(0);
});

it("imports and refreshes a local git Skill by commit SHA", async () => {
  const root = await temp();
  const repo = join(root, "repo");
  await mkdir(repo, { recursive: true });
  await mkdir(repo, { recursive: true });
  const source = repo;
  await writeFile(
    join(source, "SKILL.md"),
    "---\nname: git-demo\ndescription: Test git-demo\n---\n\nfirst\n",
  );
  await git("git", ["init", "-q", repo]);
  await git("git", ["-C", repo, "config", "user.email", "test@example.com"]);
  await git("git", ["-C", repo, "config", "user.name", "Test"]);
  await git("git", ["-C", repo, "add", "."]);
  await git("git", ["-C", repo, "commit", "-qm", "first"]);
  const library = new SkillLibrary(join(root, "state"));
  const origin = { type: "git" as const, url: `file://${repo}`, ref: "HEAD" };
  const first = await library.addSkill(origin);
  expect(first.sha).toMatch(/^[a-f0-9]{40}$/);
  expect((await library.skillFile("git-demo", "SKILL.md")).toString()).toContain("first");
  await writeFile(
    join(source, "SKILL.md"),
    "---\nname: git-demo\ndescription: Test git-demo\n---\n\nsecond\n",
  );
  await git("git", ["-C", repo, "add", "."]);
  await git("git", ["-C", repo, "commit", "-qm", "second"]);
  const preview = await library.previewSkillUpdate("git-demo", origin);
  expect(preview.incoming.sha).toMatch(/^[a-f0-9]{40}$/);
  await library.applySkillUpdate("git-demo", preview.incoming.sha);
  expect((await library.skillFile("git-demo", "SKILL.md")).toString()).toContain("second");
  const lock = JSON.parse(await readFile(join(root, "state/skills.lock.json"), "utf8"));
  expect(lock.skills["git-demo"].source.url).toBe(`file://${repo}`);
  expect(lock.skills["git-demo"].contentHash).toMatch(/^[a-f0-9]{64}$/);
});

it("keeps the installed git Skill when URL or ref refresh fails", async () => {
  const root = await temp();
  const repo = join(root, "repo");
  await mkdir(repo, { recursive: true });
  await writeFile(
    join(repo, "SKILL.md"),
    "---\nname: git-demo\ndescription: Test git-demo\n---\n\nstable\n",
  );
  await git("git", ["init", "-q", repo]);
  await git("git", ["-C", repo, "config", "user.email", "test@example.com"]);
  await git("git", ["-C", repo, "config", "user.name", "Test"]);
  await git("git", ["-C", repo, "add", "."]);
  await git("git", ["-C", repo, "commit", "-qm", "first"]);
  const library = new SkillLibrary(join(root, "state"));
  await library.addSkill({ type: "git", url: `file://${repo}` });
  await expect(
    library.previewSkillUpdate("git-demo", { type: "git", url: "file:///does/not/exist" }),
  ).rejects.toThrow(/Git Skill source failed/);
  await expect(
    library.previewSkillUpdate("git-demo", {
      type: "git",
      url: `file://${repo}`,
      ref: "no-such-ref",
    }),
  ).rejects.toThrow(/Git Skill source failed/);
  expect((await library.skillFile("git-demo", "SKILL.md")).toString()).toContain("stable");
});

it("persists a preview across library instances and rolls back an installed revision", async () => {
  const root = await temp();
  const source = await put(root, "demo", "old");
  const state = join(root, "state");
  const firstLibrary = new SkillLibrary(state);
  const first = await firstLibrary.addSkill(source);
  await writeFile(
    join(source, "SKILL.md"),
    "---\nname: demo\ndescription: Test demo\n---\n\nnew\n",
  );
  const preview = await firstLibrary.previewSkillUpdate("demo");
  const secondLibrary = new SkillLibrary(state);
  await secondLibrary.applySkillUpdate("demo", preview.incoming.sha, preview.previewId);
  expect((await secondLibrary.skillFile("demo", "SKILL.md")).toString()).toContain("new");
  const rolled = await secondLibrary.rollbackSkill("demo", first.sha);
  expect(rolled.restoredSha).toBe(first.sha);
  expect((await secondLibrary.skillFile("demo", "SKILL.md")).toString()).toContain("old");
  expect(
    (await secondLibrary.list())[0]?.history?.some(
      (revision) => revision.sha === preview.incoming.sha,
    ),
  ).toBe(true);
});
