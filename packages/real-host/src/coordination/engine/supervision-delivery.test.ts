import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AgentBridge } from "../agent-bridge.js";
import { Engine } from "../engine.js";
import { DaemonHub } from "../../daemon/hub.js";
import { daemonDriver } from "../../daemon/runtime.js";
import { RuntimeRegistry } from "../../runtime/index.js";
import { RunStore } from "../../work/run-store.js";
import { type Bench, makeBench, openHost, waitFor } from "./host.fixture.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

it("returns one persisted supervision Run after duplicate delivery, lost response and engine restart", async () => {
  const host = await openHost(bench);
  const project = (await host.project())!;
  const agents = await host.agents();
  const state = join(bench.dir, "delivery-state");
  const hub = new DaemonHub({ stateDir: state });
  const open = async () => {
    const store = new RunStore(bench.repo, state);
    await store.load();
    const bridge = new AgentBridge(store, host, {
      repoRoot: bench.repo,
      stateDir: state,
      project: () => host.project(),
    });
    await bridge.start();
    const engine = new Engine({
      store,
      bridge,
      runtimes: new RuntimeRegistry(daemonDriver(hub)),
      shimPath: join(bench.dir, "shim", "mcp-stdio.js"),
      binDir: join(state, "bin"),
      project: () => project,
      tasks: async () => [...(await host.tasks())],
      areas: () => host.areas(),
      agents: () => host.agents(),
      context: { readContext: async () => [], missing: async () => [] },
      setTaskStatus: async () => {
        throw new Error("Supervision must not change work status");
      },
      saveArea: (input) => host.saveArea(input),
      createTask: (input) => host.createTask(input),
    });
    return {
      engine,
      store,
      close: async () => {
        await engine.close();
        await bridge.stop();
        store.close();
      },
    };
  };
  let current = await open();
  const delivery = { id: "finished-child-1", snapshotRevision: "snapshot-1" };
  try {
    const [a, b] = await Promise.all([
      current.engine.wakeSupervisor("ada", "真实检查已结束", agents, delivery),
      current.engine.wakeSupervisor("ada", "真实检查已结束", agents, delivery),
    ]);
    expect(a.id).toBe(b.id);
    expect(current.store.runs.size).toBe(1);
    await expect(
      current.engine.wakeSupervisor("ada", "变更载荷", agents, delivery),
    ).rejects.toThrow("SUPERVISION_REQUEST_CONFLICT");
    // A caller that lost its acknowledgement can read the accepted Run and retry safely.
    expect((await current.engine.readSupervisionDelivery(delivery.id))?.id).toBe(a.id);
    await waitFor(() => !current.engine.isLive(current.store.runs.get(a.id)!));
    const outcome = current.store.runs.get(a.id)!.outcome;
    await current.close();
    current = await open();
    const retried = await current.engine.wakeSupervisor("ada", "真实检查已结束", agents, delivery);
    expect(retried).toMatchObject({ id: a.id, outcome });
    expect(current.store.runs.size).toBe(1);
    expect(
      current.store.events
        .get(a.id)
        ?.filter((event) => event.kind === "message" && event.role === "system"),
    ).toHaveLength(1);
  } finally {
    await current.close();
    await hub.close();
  }
});
