import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createRegistry } from "./coordination/tools/commands/index.js";
import type { CommandContext } from "./coordination/tools/registry.js";
import { RealHost } from "./platform/real-host.js";
import { ProjectContentFiles } from "./work/project-content.js";

async function repo(prefix: string): Promise<{ dir: string; root: string }> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  const root = join(dir, "repo");
  await mkdir(root);
  execFileSync("git", ["init", "-q"], { cwd: root });
  return { dir, root };
}

describe("notes: starter note and canvases", () => {
  it("writes the starter note once, and deleting it does not bring it back", async () => {
    const { dir, root } = await repo("align-starter-");
    const host = new RealHost({ stateDir: join(dir, "state") });
    try {
      await host.openProject(root);
      const first = await host.listProjectNotes(root);
      expect(first).toHaveLength(1);
      expect(first[0]?.title).toBe("欢迎使用笔记");
      expect(await host.listProjectNotes(root)).toHaveLength(1);
      await host.deleteProjectNote(first[0]!.id, root);
      expect(await host.listProjectNotes(root)).toEqual([]);
      await host.close(0);
      const again = new RealHost({ stateDir: join(dir, "state") });
      await again.openProject(root);
      expect(await again.listProjectNotes(root)).toEqual([]);
      await again.close(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("offers no starter note to a project that already has notes", async () => {
    const { dir, root } = await repo("align-starter-existing-");
    const host = new RealHost({ stateDir: join(dir, "state") });
    try {
      await host.openProject(root);
      await host.writeProjectContent(".work/notes/mine.md", "# Mine", root, null);
      expect((await host.listProjectNotes(root)).map((note) => note.title)).toEqual(["Mine"]);
    } finally {
      await host.close(0);
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("creates, renames, saves and deletes a hand-drawn canvas note", async () => {
    const { dir, root } = await repo("align-canvas-note-");
    const host = new RealHost({ stateDir: join(dir, "state") });
    try {
      await host.openProject(root);
      const note = await host.createProjectCanvas!("草图", root);
      expect(note).toMatchObject({ kind: "canvas", title: "草图" });
      const scene = await host.readFile(note.path, root);
      await host.writeFile(note.path, scene.replace("[]", "[1]"), root, scene);
      await expect(host.writeFile(note.path, "x", root, scene)).rejects.toThrow(
        "FILE_CONTENT_CONFLICT",
      );
      const renamed = await host.renameProjectNote(note.id, "新草图", root);
      expect(renamed.title).toBe("新草图");
      expect(
        (await host.listProjectNotes(root)).filter((item) => item.kind === "canvas"),
      ).toHaveLength(1);
      await host.deleteProjectNote(note.id, root);
      expect((await host.listProjectNotes(root)).some((item) => item.id === note.id)).toBe(false);
    } finally {
      await host.close(0);
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("moves canvases registered as context into the notes when the project opens", async () => {
    const { dir, root } = await repo("align-canvas-migrate-");
    const state = join(dir, "state");
    const host = new RealHost({ stateDir: state });
    try {
      await host.openProject(root);
      const old = await host.createCanvas!({ title: "旧画布" });
      const drawing = `${JSON.stringify({ type: "excalidraw", version: 2, elements: [{ id: "a" }] })}\n`;
      await host.writeFile(old.path, drawing, root);
      await host.close(0);

      const reopened = new RealHost({ stateDir: state });
      await reopened.openProject(root);
      expect((await reopened.contextResources()).filter((item) => item.kind === "canvas")).toEqual(
        [],
      );
      const notes = await reopened.listProjectNotes(root);
      const moved = notes.find((note) => note.kind === "canvas");
      expect(moved?.title).toBe("旧画布");
      expect(await reopened.readFile(moved!.path, root)).toBe(drawing);
      await expect(stat(join(root, old.path))).rejects.toThrow();
      await reopened.close(0);

      const third = new RealHost({ stateDir: state });
      await third.openProject(root);
      expect(
        (await third.listProjectNotes(root)).filter((note) => note.kind === "canvas"),
      ).toHaveLength(1);
      await third.close(0);
      expect(
        JSON.parse(await readFile(join(root, ".work/notes/index.json"), "utf8")),
      ).toMatchObject({
        starterWritten: true,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("note commands for agents", () => {
  async function setup() {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "align-note-cmd-")));
    const files = new ProjectContentFiles(dir);
    const ctx = {
      runId: "r",
      agentId: "ada",
      taskId: null,
      agentName: "Ada",
      language: "en",
      project: null,
      deps: {
        host: {
          notes: () => files.notes(),
          readNote: (path: string) => files.read(path),
          writeNote: (path: string, content: string, expected: string | null) =>
            files.write(path, content, expected),
        },
      },
    } as unknown as CommandContext;
    const run = (name: string, args: Record<string, unknown>) =>
      createRegistry()
        .commands.find((command) => command.descriptor.name === name)!
        .handler(ctx, args);
    return { dir, files, run };
  }

  it("lists, reads, creates and rewrites notes, and refuses a stale rewrite", async () => {
    const { dir, files, run } = await setup();
    try {
      await files.createCanvas("a drawing");
      const created = (await run("note.write", { title: "Plan", content: "ship it" })) as {
        id: string;
        title: string;
        created: boolean;
      };
      expect(created).toMatchObject({ title: "Plan", created: true });
      const listed = (await run("note.list", {})) as { notes: { id: string; title: string }[] };
      expect(listed.notes.map((note) => note.title)).toEqual(["Plan"]); // the canvas is the person's
      const read = (await run("note.read", { id: created.id })) as { content: string };
      expect(read.content).toContain("ship it");
      await run("note.write", {
        id: created.id,
        content: "# Plan\n\nrevised",
        expected: read.content,
      });
      await expect(
        run("note.write", { id: created.id, content: "# Plan\n\nlate", expected: read.content }),
      ).rejects.toMatchObject({ code: "conflict" });
      await expect(run("note.read", { id: "../x" })).rejects.toMatchObject({ code: "bad_args" });
      expect(((await run("note.list", { query: "zzz" })) as { notes: unknown[] }).notes).toEqual(
        [],
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
