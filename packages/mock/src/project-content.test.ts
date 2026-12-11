import { expect, test } from "vitest";
import { MockHost } from "./mock.js";

test("registered notes and canonical content share one file across writes, conflicts and project switches", async () => {
  const host = new MockHost({ tickMs: 0 });
  try {
    const root = (await host.project())!.repoRoot;
    const resource = (await host.contextResources()).find(
      (entry) => entry.path === ".work/notes/auth.md",
    )!;
    const original = await host.readFile(resource.path, root);
    expect(await host.readProjectContent(resource.path, root)).toBe(original);
    expect(
      (await host.listProjectNotes(root)).find((note) => note.path === resource.path)?.id,
    ).toBe("auth");
    const edited = original + "\nCanonical note edit\n";
    await host.writeProjectContent(resource.path, edited, root, original);
    expect(await host.readFile(resource.path, root)).toBe(edited);
    expect((await host.readContentVersion({ kind: "context", id: resource.id }, root)).body).toBe(
      edited,
    );
    await expect(host.writeFile(resource.path, "stale", root, original)).rejects.toThrow(
      "FILE_CONTENT_CONFLICT",
    );
    await host.writeFile(resource.path, "# Updated through the file API\n", root, edited);
    await expect(host.writeProjectContent(resource.path, "stale", root, edited)).rejects.toThrow(
      "PROJECT_CONTENT_CONFLICT",
    );
    expect((await host.listProjectNotes(root)).find((note) => note.id === "auth")?.title).toBe(
      "Updated through the file API",
    );
    await host.openProject("/Users/me/another-note-project");
    expect(
      await host.readProjectContent(resource.path, "/Users/me/another-note-project"),
    ).toBeNull();
    await expect(
      host.writeProjectContent(resource.path, "wrong project", root, null),
    ).rejects.toThrow();
    await host.openProject(root);
    expect(await host.readProjectContent(resource.path, root)).toBe(
      "# Updated through the file API\n",
    );
    expect(await host.readFile(resource.path, root)).toBe("# Updated through the file API\n");
  } finally {
    host.dispose();
  }
});
