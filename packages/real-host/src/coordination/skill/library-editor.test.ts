import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterEach, expect, test } from "vitest";
import { SkillLibrary } from "./library.js";
const roots: string[] = [];
const body = (text: string) => `---\nname: review\ndescription: Review code\n---\n${text}\n`;
const revision = (item: { revision?: string }): string => {
  expect(item.revision).toMatch(/^[a-f0-9]{64}$/);
  return item.revision!;
};
const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), "align-library-editor-"));
  roots.push(root);
  return { root, state: join(root, "state"), library: new SkillLibrary(join(root, "state")) };
};
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

test("a persisted preview survives restart and applies only reviewed bytes with an idempotent receipt", async () => {
  const { root, state, library } = await setup(),
    source = join(root, "source");
  await mkdir(source);
  await writeFile(join(source, "SKILL.md"), body("one"));
  const first = await library.addSkill(source);
  await writeFile(join(source, "SKILL.md"), body("reviewed"));
  const preview = await library.previewSkillUpdate("review", undefined, {
    expectedRevision: revision(first),
  });
  await writeFile(join(source, "SKILL.md"), body("changed after review"));
  const restarted = new SkillLibrary(state);
  expect(
    (await restarted.skillFile("review", "SKILL.md", { previewId: preview.previewId })).toString(),
  ).toBe(body("reviewed"));
  const saved = await restarted.applySkillUpdate(
    "review",
    preview.incoming.revision,
    preview.previewId,
    first.revision,
  );
  expect((await restarted.skillFile("review", "SKILL.md")).toString()).toBe(body("reviewed"));
  const later = await restarted.previewSkillUpdate("review", undefined, {
    expectedRevision: revision(saved),
    edits: [{ op: "put", path: "SKILL.md", content: body("later") }],
  });
  await restarted.applySkillUpdate("review", later.incoming.revision, later.previewId);
  const retry = await new SkillLibrary(state).applySkillUpdate(
    "review",
    preview.incoming.revision,
    preview.previewId,
  );
  expect(retry.revision).toBe(saved.revision);
  expect((await restarted.skillFile("review", "SKILL.md")).toString()).toBe(body("later"));
});

test("concurrent editors fail CAS while support-file rename preserves executable bytes and history", async () => {
  const { state, library } = await setup();
  const initial = await library.addSkill({
    type: "manual",
    files: [
      { op: "put", path: "SKILL.md", content: body("one") },
      { op: "put", path: "scripts/check.sh", content: "#!/bin/sh\necho check\n", executable: true },
    ],
  });
  const first = await library.previewSkillUpdate("review", undefined, {
    expectedRevision: revision(initial),
    edits: [{ op: "move", from: "scripts/check.sh", path: "scripts/verify.sh" }],
  });
  const second = await library.previewSkillUpdate("review", undefined, {
    expectedRevision: revision(initial),
    edits: [{ op: "put", path: "notes.md", content: "another editor" }],
  });
  const updated = await library.applySkillUpdate(
    "review",
    first.incoming.revision,
    first.previewId,
  );
  await expect(
    library.applySkillUpdate("review", second.incoming.revision, second.previewId),
  ).rejects.toThrow(/stale/);
  const selected = await library.resolveSelection(`lib:review@${updated.revision}`);
  const fs = await import("node:fs/promises");
  expect((await fs.stat(join(selected.path, "scripts/verify.sh"))).mode & 0o111).not.toBe(0);
  expect(
    (
      await library.skillFile("review", "scripts/check.sh", { revision: revision(initial) })
    ).toString(),
  ).toContain("echo check");
  await expect(
    library.previewSkillUpdate("review", undefined, {
      expectedRevision: revision(updated),
      edits: [{ op: "delete", path: "SKILL.md" }],
    }),
  ).rejects.toThrow(/cannot be removed/);
  await new SkillLibrary(state).rollbackSkill("review", initial.revision!, updated.revision);
  expect((await library.skillFile("review", "scripts/check.sh")).toString()).toContain(
    "echo check",
  );
});

test("editing a Git import separates its content revision from source commit and never retargets old pins", async () => {
  const { root, library } = await setup(),
    repo = join(root, "git");
  await mkdir(repo);
  await writeFile(join(repo, "SKILL.md"), body("upstream"));
  const git = promisify(execFile);
  await git("git", ["init", "-q", repo]);
  await git("git", ["-C", repo, "config", "user.name", "Fixture"]);
  await git("git", ["-C", repo, "config", "user.email", "fixture@example.invalid"]);
  await git("git", ["-C", repo, "add", "."]);
  await git("git", ["-C", repo, "commit", "-qm", "fixture"]);
  const imported = await library.addSkill({ type: "git", url: `file://${repo}` });
  expect(imported.sourceCommit).toMatch(/^[a-f0-9]{40}$/);
  const preview = await library.previewSkillUpdate("review", undefined, {
    expectedRevision: revision(imported),
    edits: [{ op: "put", path: "SKILL.md", content: body("local edit") }],
  });
  const edited = await library.applySkillUpdate(
    "review",
    preview.incoming.revision,
    preview.previewId,
  );
  expect(edited.sourceCommit).toBe(imported.sourceCommit);
  expect(edited.revision).not.toBe(imported.revision);
  expect(edited.sha).toBe(edited.revision);
  await expect(library.resolveSelection(`lib:review@${imported.sha}`)).rejects.toThrow(
    /unavailable/,
  );
  await expect(library.resolveSelection(`lib:review@${imported.revision}`)).rejects.toThrow(
    /unavailable/,
  );
  expect(
    await readFile(
      join((await library.resolveSelection(`lib:review@${edited.revision}`)).path, "SKILL.md"),
      "utf8",
    ),
  ).toBe(body("local edit"));
  await library.rollbackSkill("review", imported.sha, edited.revision);
  expect((await library.resolveSelection(`lib:review@${imported.sha}`)).revision).toBe(
    imported.revision,
  );
});

test("legacy locks are verified and upgraded without dropping their exact pinned identity", async () => {
  const { root, state } = await setup(),
    source = join(root, "source");
  await mkdir(source);
  await writeFile(join(source, "SKILL.md"), body("legacy"));
  const { skillTree } = await import("./skill-tree.js"),
    snapshot = await skillTree(source);
  await mkdir(join(state, "skills/review"), { recursive: true });
  await writeFile(join(state, "skills/review/SKILL.md"), body("legacy"));
  await writeFile(
    join(state, "skills.lock.json"),
    JSON.stringify({
      version: 1,
      skills: {
        review: {
          name: "review",
          source: { type: "local", path: source },
          sha: snapshot.contentHash,
          contentHash: snapshot.contentHash,
          addedAt: "2026-01-01",
          updatedAt: "2026-01-01",
        },
      },
    }),
  );
  const library = new SkillLibrary(state);
  expect((await library.resolveSelection(`lib:review@${snapshot.contentHash}`)).revision).toBe(
    snapshot.revision,
  );
  const preview = await library.previewSkillUpdate("review", undefined, {
    expectedRevision: revision(snapshot),
    edits: [{ op: "put", path: "notes.md", content: "new" }],
  });
  await library.applySkillUpdate("review", preview.incoming.revision, preview.previewId);
  await expect(library.resolveSelection(`lib:review@${snapshot.contentHash}`)).rejects.toThrow(
    /unavailable/,
  );
  expect(JSON.parse(await readFile(join(state, "skills.lock.json"), "utf8")).version).toBe(2);
  expect(
    (await library.skillFile("review", "SKILL.md", { revision: snapshot.revision })).toString(),
  ).toBe(body("legacy"));
});

test("first import can be inspected before installation and concurrent creation cannot be overwritten", async () => {
  const { library, state } = await setup();
  const source = {
    type: "manual" as const,
    files: [{ op: "put" as const, path: "SKILL.md", content: body("preview first") }],
  };
  const preview = await library.previewSkillUpdate("", source);
  expect(await library.list()).toEqual([]);
  expect(
    (
      await new SkillLibrary(state).skillFile("review", "SKILL.md", {
        previewId: preview.previewId,
      })
    ).toString(),
  ).toBe(body("preview first"));
  await library.applySkillUpdate("review", preview.incoming.revision, preview.previewId);
  expect((await library.list())[0]?.name).toBe("review");
  const second = {
    ...source,
    files: [{ op: "put" as const, path: "SKILL.md", content: body("would update") }],
  };
  const conflict = await library.previewSkillUpdate("", second);
  expect(conflict.current?.revision).toBe(preview.incoming.revision);
  const newer = await library.previewSkillUpdate("review", undefined, {
    expectedRevision: preview.incoming.revision,
    edits: [{ op: "put", path: "notes.md", content: "newer" }],
  });
  await library.applySkillUpdate("review", newer.incoming.revision, newer.previewId);
  await expect(
    library.applySkillUpdate("review", conflict.incoming.revision, conflict.previewId),
  ).rejects.toThrow(/stale/);
});

test("one Git commit cannot retarget a legacy pin to another same-name subdirectory", async () => {
  const { root, state, library } = await setup(),
    repo = join(root, "git");
  for (const name of ["a", "b"]) {
    await mkdir(join(repo, name), { recursive: true });
    await writeFile(join(repo, name, "SKILL.md"), body(name));
  }
  const git = promisify(execFile);
  await git("git", ["init", "-q", repo]);
  await git("git", ["-C", repo, "add", "."]);
  await git("git", [
    "-C",
    repo,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-qm",
    "fixture",
  ]);
  const source = { type: "git" as const, url: `file://${repo}`, subdir: "a" };
  const first = await library.addSkill(source);
  const pin = `lib:review@${first.sha}`;
  expect((await library.resolveSelection(pin)).revision).toBe(first.revision);
  const preview = await library.previewSkillUpdate("review", { ...source, subdir: "b" });
  const second = await library.applySkillUpdate(
    "review",
    preview.incoming.revision,
    preview.previewId,
  );
  expect(second.sourceCommit).toBe(first.sourceCommit);
  expect(second.revision).not.toBe(first.revision);
  await expect(new SkillLibrary(state).resolveSelection(pin)).rejects.toThrow(
    /unavailable|ambiguous/,
  );
  expect((await library.resolveSelection(`lib:review@${second.revision}`)).revision).toBe(
    second.revision,
  );
  expect((await library.list())[0]?.aliases).not.toContain(pin);
  await expect(library.rollbackSkill("review", first.sha)).rejects.toThrow(/ambiguous/);
  await expect(library.skillFile("review", "SKILL.md", { revision: first.sha })).rejects.toThrow(
    /ambiguous/,
  );
  // Pre-ledger locks must recover the ambiguity from retained history, never guess latest.
  const lockPath = join(state, "skills.lock.json");
  const legacy = JSON.parse(await readFile(lockPath, "utf8"));
  delete legacy.commitPins;
  await writeFile(lockPath, JSON.stringify(legacy));
  await expect(new SkillLibrary(state).resolveSelection(pin)).rejects.toThrow(
    /unavailable|ambiguous/,
  );
  await library.rollbackSkill("review", revision(first), revision(second));
  expect((await library.resolveSelection(`lib:review@${first.revision}`)).revision).toBe(
    first.revision,
  );
  await expect(library.resolveSelection(pin)).rejects.toThrow(/unavailable|ambiguous/);
  await library.removeSkill("review");
  await library.addSkill({ ...source, subdir: "b" });
  await expect(new SkillLibrary(state).resolveSelection(pin)).rejects.toThrow(
    /unavailable|ambiguous/,
  );
});
