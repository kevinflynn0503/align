import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { RealHost } from "./platform/real-host.js";
import type { MaterialNetwork } from "./work/material-import.js";

const roots: string[] = [];
const fixture = async (materialNetwork?: MaterialNetwork) => {
  const dir = await mkdtemp(join(tmpdir(), "align-material-import-"));
  roots.push(dir);
  const repo = join(dir, "repo");
  await mkdir(repo);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  const host = new RealHost({
    stateDir: join(dir, "state"),
    ...(materialNetwork ? { materialNetwork } : {}),
  });
  await host.openProject(repo);
  return { dir, repo, host };
};

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

it("imports a bounded web page once and keeps its fixed note version after restart", async () => {
  const requests: { host: string; address: string }[] = [];
  let article =
    "<!doctype html><title>Release notes</title><main><h1>Release notes</h1><p>First paragraph.</p><p>The durable imported article body.</p></main>";
  const materialNetwork: MaterialNetwork = {
    resolve: async (hostname) => [
      { address: hostname === "source.example" ? "198.18.9.46" : "8.8.8.8", family: 4 },
    ],
    request: async (url, addresses) => {
      requests.push({ host: url.hostname, address: addresses[0]!.address });
      return url.hostname === "source.example"
        ? {
            status: 302,
            headers: { location: "https://final.example/article" },
            bytes: new Uint8Array(),
          }
        : {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
            bytes: new TextEncoder().encode(article),
          };
    },
  };
  const { dir, repo, host } = await fixture(materialNetwork);
  const input = { kind: "web" as const, url: "https://source.example/release" };
  const imported = await host.importProjectMaterial(input, repo);
  expect(imported.note).toMatchObject({
    title: "Release notes",
    material: { kind: "web", finalUrl: "https://final.example/article" },
  });
  expect(imported.version.body).toContain("First paragraph.\n\nThe durable imported article body.");
  expect(requests).toEqual([
    { host: "source.example", address: "198.18.9.46" },
    { host: "final.example", address: "8.8.8.8" },
  ]);
  expect(await host.listContentVersions(imported.version.ref, repo)).toHaveLength(1);
  await expect(
    host.importProjectMaterial({ kind: "web", url: "http://198.18.9.46/" }, repo),
  ).rejects.toThrow("MATERIAL_URL_PRIVATE");
  expect((await host.importProjectMaterial(input, repo)).note.id).toBe(imported.note.id);
  article =
    "<!doctype html><title>Release notes</title><main><h1>Release notes</h1><p>A later source revision.</p></main>";
  const updated = await host.importProjectMaterial(input, repo);
  expect(updated.note.id).toBe(imported.note.id);
  expect(updated.version.body).toContain("A later source revision.");
  expect(await host.listContentVersions(imported.version.ref, repo)).toHaveLength(2);

  await host.close(0);
  const reopened = new RealHost({ stateDir: join(dir, "state-reopened") });
  await reopened.openProject(repo);
  expect((await reopened.listProjectNotes(repo))[0]?.material?.sourceHash).toBe(
    updated.source.sourceHash,
  );
  expect(
    (await reopened.readContentVersion(imported.version.ref, repo, imported.version.revision)).body,
  ).toBe(imported.version.body);
  await reopened.close(0);
});

it("extracts page-labelled PDF text, preserves the original, and rejects textless PDFs", async () => {
  const { repo, host } = await fixture();
  const pdf = await readFile(new URL("./fixtures/material-two-page.pdf", import.meta.url));
  const imported = await host.importProjectMaterial(
    { kind: "pdf", name: "two-page.pdf", dataBase64: pdf.toString("base64") },
    repo,
  );
  expect(imported.note.material).toMatchObject({ kind: "pdf", pageCount: 2 });
  expect(imported.version.body).toContain("## 第 1 页");
  expect(imported.version.body).toContain("First imported material page");
  expect(imported.version.body).toContain("## 第 2 页");
  expect(imported.version.body).toContain("Second imported material page");
  expect(
    existsSync(join(repo, (imported.source as { attachmentPath: string }).attachmentPath)),
  ).toBe(true);

  const textless = Buffer.from(
    pdf
      .toString("latin1")
      .replace("First imported material page", " ".repeat("First imported material page".length))
      .replace("Second imported material page", " ".repeat("Second imported material page".length)),
    "latin1",
  );
  await expect(
    host.importProjectMaterial(
      { kind: "pdf", name: "scan.pdf", dataBase64: textless.toString("base64") },
      repo,
    ),
  ).rejects.toThrow("MATERIAL_PDF_NO_EXTRACTABLE_TEXT");
  await host.close(0);
});

it("keeps Chinese font runs contiguous and ignores an empty browser PDF title", async () => {
  const { repo, host } = await fixture();
  // Chromium's printed fixture maps some glyphs to compatibility radicals; retain those source characters.
  const pdf = await readFile(new URL("./fixtures/material-cjk-font-runs.pdf", import.meta.url));
  try {
    const imported = await host.importProjectMaterial(
      { kind: "pdf", name: "中文资料.pdf", dataBase64: pdf.toString("base64") },
      repo,
    );
    expect(imported.note.title).toBe("中文资料");
    expect(imported.version.body).toContain("中⽂资料导⼊");
    expect(imported.version.body).toContain("第⼆⻚核对");
  } finally {
    await host.close(0);
  }
});
