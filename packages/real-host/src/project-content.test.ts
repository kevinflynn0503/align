import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { ProjectContentFiles } from "./work/project-content.js";
import { RealHost } from "./platform/real-host.js";
import { RpcClient } from "./platform/rpc/client.js";
import { RpcServer } from "./platform/rpc/server.js";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1cAAAAASUVORK5CYII=";

it("persists notes and canvas, rejects stale writes and verifies image bytes after reopen", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-content-"));
  try {
    const files = new ProjectContentFiles(root);
    const path = ".work/notes/first.md";
    await files.write(path, "# 想法\n\n正文", null);
    await symlink(root, join(root, "alias"));
    const secondWriter = new ProjectContentFiles(join(root, "alias"));
    const concurrent = await Promise.allSettled([
      files.write(path, "甲", "# 想法\n\n正文"),
      secondWriter.write(path, "乙", "# 想法\n\n正文"),
    ]);
    expect(concurrent.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    expect((await files.notes())[0]?.updatedAt).toEqual(expect.any(String));
    const image = await files.addImage({ dataUrl: PNG });
    const note = `无标题的首行\n\n![截图](${image.path})`;
    await files.write(path, note, await files.read(path));
    await files.write(".work/space.json", '{"notes":["first"]}', null);
    const reopened = new ProjectContentFiles(root);
    expect(await reopened.read(path)).toBe(note);
    expect((await reopened.notes())[0]?.title).toBe("无标题的首行");
    expect(await reopened.readImage(image.path)).toBe(PNG);
    expect(await reopened.read(".work/space.json")).toBe('{"notes":["first"]}');
    await writeFile(join(root, image.path), "tampered");
    await expect(reopened.readImage(image.path)).rejects.toThrow();
    await expect(files.write(".work/notes/../../README.md", "bad", null)).rejects.toThrow();
    await mkdir(join(root, "outside"));
    await symlink(join(root, "outside"), join(root, ".work/notes/link.md"));
    await expect(files.write(".work/notes/link.md", "bad", null)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("carries notes and image APIs across RPC and rejects requests after the project switches", async () => {
  const dir = await realpath(await mkdtemp(join("/tmp", "align-notes-rpc-")));
  const host = new RealHost({ stateDir: join(dir, "state") });
  const server = new RpcServer(() => host, { socketPath: join(dir, "host.sock"), token: "test" });
  let client: RpcClient | undefined;
  try {
    const alpha = join(dir, "alpha");
    const beta = join(dir, "beta");
    for (const root of [alpha, beta]) {
      await mkdir(root);
      execFileSync("git", ["init", "-q"], { cwd: root });
    }
    await host.openProject(alpha);
    await server.listen();
    client = await RpcClient.connect(join(dir, "host.sock"), "test");
    await client.writeProjectContent(".work/notes/one.md", "# Alpha", alpha, null);
    const image = await client.addProjectImage({ dataUrl: PNG }, alpha);
    expect(await client.readProjectImage(image.path, alpha)).toBe(PNG);
    expect((await client.listProjectNotes(alpha))[0]?.title).toBe("Alpha");
    await client.openProject(beta);
    await expect(
      client.writeProjectContent(".work/notes/one.md", "wrong", alpha, "# Alpha"),
    ).rejects.toThrow();
    // the other project has only its own starter note, never alpha's
    expect((await client.listProjectNotes(beta)).map((note) => note.title)).toEqual([
      "欢迎使用笔记",
    ]);
    expect(await readFile(join(alpha, ".work/notes/one.md"), "utf8")).toBe("# Alpha");
    await client.openProject(alpha);
    expect(await client.readProjectContent(".work/notes/one.md", alpha)).toBe("# Alpha");
  } finally {
    client?.close();
    await server.close();
    await host.close(0);
    await rm(dir, { recursive: true, force: true });
  }
});
