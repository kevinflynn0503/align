import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { type Bench, makeBench, openHost } from "../coordination/engine/host.fixture.js";
import { projectCallbacks } from "./project-callbacks.js";

/*
 * D-3. `Host.writeFile` takes a fourth argument, `expectedContent`, and
 * `WorkflowStore.writeDocument` refuses with `FILE_CONTENT_CONFLICT` when it no
 * longer matches. Two callers dropped it — the UI's store (`store/types.ts`
 * declared two parameters, `store/actions/files.ts` passed three) and the
 * Agent's, whose `HostCallbacks` write surface was fixed at two — so that
 * branch never ran and a concurrent edit was lost instead of refused.
 *
 * Every test here interleaves two writers. A single writer that writes and
 * reads back cannot see this: the bytes it reads back are its own, which is
 * exactly why `screens/files/save.ts`'s read-back reported success.
 */

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

/**
 * A registered, writable document — `writeDocument` only accepts those, and
 * `createCanvas` is the one registration the public Host surface offers.
 */
async function registered(host: Awaited<ReturnType<typeof openHost>>, body: string) {
  const resource = await host.createCanvas({ title: "计划" });
  await host.writeFile(resource.path, body, bench.repo);
  return resource.path;
}

const onDisk = (path: string) => readFile(join(bench.repo, path), "utf8");

it("refuses the second writer instead of dropping the first one's edit", async () => {
  const host = await openHost(bench);
  const path = await registered(host, "第一版\n");

  // Both writers read the same bytes. The person saves first; the Agent's save
  // still believes the old bytes.
  const base = await host.readFile(path, bench.repo);
  await host.writeFile(path, "人改的版本\n", bench.repo, base);

  await expect(host.writeFile(path, "Agent 改的版本\n", bench.repo, base)).rejects.toThrow(
    "FILE_CONTENT_CONFLICT",
  );
  expect(await onDisk(path)).toBe("人改的版本\n");
});

it("loses the first writer's edit when the expectation is left out", async () => {
  // The control case: the same interleaving without the fourth argument. This
  // is what both call sites did, and it is silent — no error, no conflict, the
  // paragraph is simply gone.
  const host = await openHost(bench);
  const path = await registered(host, "第一版\n");
  const base = await host.readFile(path, bench.repo);

  await host.writeFile(path, "人改的版本\n", bench.repo, base);
  await host.writeFile(path, "Agent 改的版本\n", bench.repo);

  expect(await onDisk(path)).toBe("Agent 改的版本\n");
  expect(await onDisk(path)).not.toContain("人改的版本");
});

it("carries the expectation through the Agent's callback surface", async () => {
  const host = await openHost(bench);
  const path = await registered(host, "第一版\n");
  // The project the session is on, i.e. the object `ProjectHost.#callbacks()`
  // builds the Agent's surface from — the same builder, not a second copy.
  const project = host.core.openProjects.find((open) => open.repoRoot === bench.repo)!;
  const callbacks = projectCallbacks(project, {});
  const base = await callbacks.readFile(path);

  await callbacks.writeFile(path, "Agent 的第一次\n", base);
  // Same callback object, stale expectation: the Agent must be refused here,
  // which is the whole point of widening `HostCallbacks.writeFile`.
  await expect(callbacks.writeFile(path, "Agent 的第二次\n", base)).rejects.toThrow(
    "FILE_CONTENT_CONFLICT",
  );
  expect(await onDisk(path)).toBe("Agent 的第一次\n");

  // Omitting it stays a last-writer-wins write, for a caller that created the file.
  await callbacks.writeFile(path, "覆盖\n");
  expect(await onDisk(path)).toBe("覆盖\n");
});

it("lets a writer that re-reads succeed on the retry", async () => {
  const host = await openHost(bench);
  const path = await registered(host, "第一版\n");
  const base = await host.readFile(path, bench.repo);
  await host.writeFile(path, "人改的版本\n", bench.repo, base);

  // What a caller does with the refusal: read again, merge, write against the
  // bytes that are actually there.
  const latest = await host.readFile(path, bench.repo);
  await host.writeFile(path, `${latest}Agent 追加的一段\n`, bench.repo, latest);
  expect(await onDisk(path)).toBe("人改的版本\nAgent 追加的一段\n");
});
