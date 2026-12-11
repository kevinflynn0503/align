import { afterEach, beforeEach, expect, it } from "vitest";
import { makeDocumentAnchor } from "@align/contracts";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { type Bench, makeBench, openHost } from "../coordination/engine/host.fixture.js";
import { RpcClient } from "../platform/rpc/client.js";
import { RpcServer } from "../platform/rpc/server.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

it("persists a version-bound annotation and restores through CAS with readback", async () => {
  const host = await openHost(bench);
  const path = ".work/notes/design.md";
  const ref = { kind: "note" as const, id: "design" };
  const server = new RpcServer(() => host, {
    socketPath: join(bench.dir, "document-versions.sock"),
    token: "test",
  });
  await server.listen();
  const client = await RpcClient.connect(join(bench.dir, "document-versions.sock"), "test");
  try {
    await client.writeProjectContent(path, "开头\n需要批注的正文\n结尾\n", bench.repo, null);
    const original = await client.readContentVersion(ref, bench.repo);
    await client.captureContentVersion(ref, original.revision, bench.repo);
    const quote = "需要批注的正文";
    const start = original.body.indexOf(quote);
    const saved = await client.saveAnnotation(
      {
        path,
        quote,
        comment: "保留这个论点",
        author: "human",
        taskId: null,
        anchor: makeDocumentAnchor(ref, original.revision, {
          quote,
          start,
          prefix: original.body.slice(0, start),
          suffix: original.body.slice(start + quote.length),
        }),
      },
      bench.repo,
    );
    expect(
      (await client.annotations(bench.repo)).find((note) => note.id === saved.id)?.anchor?.revision,
    ).toBe(original.revision);

    const changed = `新段落\n${original.body}`;
    await client.writeProjectContent(path, changed, bench.repo, original.body);
    const beforeRestore = await client.readContentVersion(ref, bench.repo);
    await client.captureContentVersion(ref, beforeRestore.revision, bench.repo);
    expect(
      (await client.listContentVersions(ref, bench.repo)).map((value) => value.revision),
    ).toEqual(expect.arrayContaining([original.revision, beforeRestore.revision]));
    const target = await client.readContentVersion(ref, bench.repo, original.revision);
    await client.writeProjectContent(path, target.body, bench.repo, beforeRestore.body);
    const readback = await client.readContentVersion(ref, bench.repo);
    expect(readback).toMatchObject({ revision: original.revision, body: original.body });
    expect(await client.readContentVersion(ref, bench.repo, beforeRestore.revision)).toMatchObject({
      body: changed,
    });

    await expect(
      client.writeProjectContent(path, changed, bench.repo, beforeRestore.body),
    ).rejects.toThrow("PROJECT_CONTENT_CONFLICT");
    expect(await client.readProjectContent(path, bench.repo)).toBe(original.body);
  } finally {
    await client.close();
    await server.close();
  }
});

it("discovers captures after reopen and restores the version saved before an earlier restore", async () => {
  const path = ".work/notes/history.md";
  const ref = { kind: "note" as const, id: "history" };
  const host = await openHost(bench);
  await host.writeProjectContent(path, "# A\n\nfirst", bench.repo, null);
  const a = await host.readContentVersion(ref, bench.repo);
  await host.captureContentVersion(ref, a.revision, bench.repo);
  await host.writeProjectContent(path, "# B\n\nsecond", bench.repo, a.body);
  const b = await host.readContentVersion(ref, bench.repo);
  await host.captureContentVersion(ref, b.revision, bench.repo);
  await host.writeProjectContent(path, a.body, bench.repo, b.body);
  await host.close();

  const reopened = await openHost(bench);
  expect(
    (await reopened.listContentVersions(ref, bench.repo)).map((value) => value.revision),
  ).toEqual(expect.arrayContaining([a.revision, b.revision]));
  const current = await reopened.readContentVersion(ref, bench.repo);
  await reopened.captureContentVersion(ref, current.revision, bench.repo);
  await reopened.writeProjectContent(path, b.body, bench.repo, current.body);
  expect(await reopened.readContentVersion(ref, bench.repo)).toMatchObject({
    revision: b.revision,
    body: b.body,
  });
  expect(await reopened.readContentVersion(ref, bench.repo, a.revision)).toEqual(a);
  expect(await reopened.readContentVersion(ref, bench.repo, b.revision)).toEqual(b);

  const other = { kind: "note" as const, id: "other" };
  await reopened.writeProjectContent(".work/notes/other.md", "other", bench.repo, null);
  const otherVersion = await reopened.readContentVersion(other, bench.repo);
  await reopened.captureContentVersion(other, otherVersion.revision, bench.repo);
  expect(
    (await reopened.listContentVersions(ref, bench.repo)).map((value) => value.revision),
  ).not.toContain(otherVersion.revision);
  await writeFile(join(bench.repo, ".work/versions", `${"f".repeat(64)}.json`), "broken");
  await expect(reopened.listContentVersions(ref, bench.repo)).rejects.toThrow();
});

it("rejects delayed annotation writes and deletes after the session switches projects", async () => {
  const other = makeBench();
  try {
    const host = await openHost(bench);
    const path = ".work/notes/shared.md";
    const ref = { kind: "note" as const, id: "shared" };
    await host.writeProjectContent(path, "same body", bench.repo, null);
    const version = await host.readContentVersion(ref, bench.repo);
    await host.captureContentVersion(ref, version.revision, bench.repo);
    const input = {
      path,
      quote: "same body",
      comment: "stays in alpha",
      author: "human",
      taskId: null,
      anchor: makeDocumentAnchor(ref, version.revision, {
        quote: "same body",
        start: 0,
        prefix: "",
        suffix: "",
      }),
    };
    const existing = await host.saveAnnotation(input, bench.repo);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const delayed = gate.then(() => host.saveAnnotation({ ...input, comment: "late" }, bench.repo));

    await host.openProject(other.repo);
    await host.writeProjectContent(path, "same body", other.repo, null);
    const same = await host.readContentVersion(ref, other.repo);
    await host.captureContentVersion(ref, same.revision, other.repo);
    release();
    await expect(delayed).rejects.toThrow();
    await expect(host.deleteAnnotation(existing.id, bench.repo)).rejects.toThrow();
    await expect(host.annotations(bench.repo)).rejects.toThrow();
    expect(await host.annotations(other.repo)).toEqual([]);
    await host.openProject(bench.repo);
    expect((await host.annotations(bench.repo)).map((note) => note.id)).toEqual([existing.id]);
  } finally {
    await other.dispose();
  }
});
