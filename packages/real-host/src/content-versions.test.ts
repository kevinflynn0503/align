import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  type Bench,
  makeBench,
  openHost,
  waitFor,
  taskStatus,
} from "./coordination/engine/host.fixture.js";
import { RpcClient } from "./platform/rpc/client.js";
import { RpcServer } from "./platform/rpc/server.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());
const ref = { kind: "note" as const, id: "source" };
const path = ".work/notes/source.md";

it("pins adopted content, keeps history after deletion and rejects stale adoption writes", async () => {
  const host = await openHost(bench);
  const task = await host.createTask({ title: "用材料实现", areaId: "core" });
  await host.writeProjectContent(path, "# 初稿\n\n原始依据", bench.repo, null);
  const draft = await host.readContentVersion(ref, bench.repo);
  await host.captureContentVersion(ref, draft.revision, bench.repo);
  const work = await host.workMaterials(task.id, bench.repo);
  const input = {
    workId: task.id,
    requestId: "adopt-source",
    ref,
    revision: draft.revision,
    expectedWorkRevision: work.revision,
  };
  const adopted = await host.adoptContentVersion(input, bench.repo);
  expect(await host.adoptContentVersion(input, bench.repo)).toEqual(adopted);
  expect((await host.workMaterials(task.id, bench.repo)).adoptions).toHaveLength(1);
  await host.writeProjectContent(path, "# 改稿\n\n新依据", bench.repo, draft.body);
  expect((await host.readContentVersion(ref, bench.repo)).revision).not.toBe(draft.revision);
  await expect(host.captureContentVersion(ref, draft.revision, bench.repo)).rejects.toThrow(
    "CONTENT_VERSION_CHANGED",
  );
  await expect(
    host.adoptContentVersion({ ...input, requestId: "stale-write" }, bench.repo),
  ).rejects.toThrow("WORK_CONTENT_CONFLICT");
  await rm(join(bench.repo, path));
  await host.close();
  const reopened = await openHost(bench);
  expect(await reopened.readContentVersion(ref, bench.repo, draft.revision)).toEqual(draft);
  expect((await reopened.workMaterials(task.id, bench.repo)).adoptions[0]?.revision).toBe(
    draft.revision,
  );
  await expect(reopened.readContentVersion(ref, bench.repo)).rejects.toThrow();
});

it("sends the adopted bytes to the CLI even when the current source has changed", async () => {
  const host = await openHost(bench);
  const task = await host.createTask({ title: "验证版本输入", areaId: "core" });
  await host.writeProjectContent(path, "frozen-source-evidence", bench.repo, null);
  const version = await host.readContentVersion(ref, bench.repo);
  await host.captureContentVersion(ref, version.revision, bench.repo);
  await host.adoptContentVersion(
    {
      workId: task.id,
      requestId: "pin",
      ref,
      revision: version.revision,
      expectedWorkRevision: (await host.workMaterials(task.id, bench.repo)).revision,
    },
    bench.repo,
  );
  await host.writeProjectContent(path, "unreviewed-new-source", bench.repo, version.body);
  await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  const calls = (await readFile(bench.log, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(calls.at(-1).prompt).toContain("frozen-source-evidence");
  expect(calls.at(-1).prompt).not.toContain("unreviewed-new-source");
});

it("carries current and historical reads across RPC with a required project scope", async () => {
  const host = await openHost(bench);
  const socketPath = join(bench.dir, "versions.sock");
  const server = new RpcServer(() => host, { socketPath, token: "test" });
  await server.listen();
  const client = await RpcClient.connect(socketPath, "test");
  try {
    await client.writeProjectContent(path, "source", bench.repo, null);
    const version = await client.readContentVersion(ref, bench.repo);
    await client.captureContentVersion(ref, version.revision, bench.repo);
    expect(await client.readContentVersion(ref, bench.repo, version.revision)).toEqual(version);
    await expect(
      client.captureContentVersion(ref, version.revision, bench.repo + "-other"),
    ).rejects.toThrow();
    await expect(
      client.readContentVersion({ kind: "note", id: "../outside" }, bench.repo),
    ).rejects.toThrow();
  } finally {
    await client.close();
    await server.close();
  }
});
