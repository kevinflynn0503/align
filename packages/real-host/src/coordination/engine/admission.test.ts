import type { Agent, Run, Task } from "@align/contracts";
import { expect, it, vi } from "vitest";
import { Engine, type EngineDeps } from "../engine.js";
import type { RunStore } from "../../work/run-store.js";

const agent = {
  id: "a",
  name: "A",
  provider: "codex",
  model: "",
  effort: "",
  instructions: "",
  isolation: "shared",
} as Agent;
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
function fixture() {
  const runs = new Map<string, Run>();
  const store = {
    runs,
    events: new Map(),
    workspaces: new Map(),
    reviews: new Map(),
    push: vi.fn(),
    emit: vi.fn(),
    onEvent: () => () => undefined,
    updateRun: (id: string, patch: Partial<Run>) => {
      const current = runs.get(id);
      if (current) runs.set(id, { ...current, ...patch });
    },
  } as unknown as RunStore;
  const deps = {
    store,
    project: () => ({ repoRoot: "/tmp", language: "en" }),
    tasks: async () => [],
    bridge: { releaseProcesses: async () => undefined },
    setTaskStatus: async () => undefined,
  } as unknown as EngineDeps;
  return { engine: new Engine(deps), deps, runs };
}

it("holds archive admission through persistence and rejects stale snapshots after the write", async () => {
  const { engine, runs } = fixture();
  const write = deferred();
  const archived = engine.withAgentArchive(agent.id, async () => {
    await write.promise;
    return "saved";
  });
  expect(() => engine.startConversation(agent, "conversation", "snapshot", "hi", "")).toThrow(
    /ARCHIVE_IN_PROGRESS/,
  );
  await expect(engine.say({ agentId: agent.id }, "hi", [agent])).rejects.toThrow(
    /ARCHIVE_IN_PROGRESS/,
  );
  await expect(engine.wakeSupervisor(agent.id, "hi", [agent])).rejects.toThrow(
    /ARCHIVE_IN_PROGRESS/,
  );
  expect(runs.size).toBe(0);
  write.resolve();
  expect(await archived).toBe("saved");
  await expect(engine.dispatch({ id: "task" } as Task, agent)).rejects.toThrow(/ARCHIVED/);
  engine.noteAgentActivated(agent.id);
  await expect(engine.withAgentArchive(agent.id, async () => "saved again")).resolves.toBe(
    "saved again",
  );
  await engine.close();
});

it("refuses archive while an admitted request is preparing before any Run exists", async () => {
  const { engine, deps, runs } = fixture();
  const preparation = deferred();
  deps.tasks = async () => {
    await preparation.promise;
    return [];
  };
  const pending = engine.dispatch({ id: "missing" } as Task, agent).catch(() => undefined);
  expect(runs.size).toBe(0);
  const write = vi.fn(async () => "never");
  await expect(engine.withAgentArchive(agent.id, write)).rejects.toThrow("AGENT_HAS_LIVE_RUNS");
  expect(write).not.toHaveBeenCalled();
  preparation.resolve();
  await pending;
  await expect(engine.withAgentArchive(agent.id, async () => "saved")).resolves.toBe("saved");
  await engine.close();
});

it("keeps terminal stop cleanup protected until its final asynchronous writes complete", async () => {
  const { engine, deps, runs } = fixture();
  const write = deferred();
  deps.setTaskStatus = () => write.promise;
  runs.set("run", { id: "run", taskId: "task", agentId: agent.id, outcome: "running" } as Run);
  const stopping = engine.stop("run");
  await vi.waitFor(() => expect(runs.get("run")?.outcome).toBe("stopped"));
  await expect(engine.withAgentArchive(agent.id, async () => "never")).rejects.toThrow(
    "AGENT_HAS_LIVE_RUNS",
  );
  write.resolve();
  await stopping;
  await expect(engine.withAgentArchive(agent.id, async () => "saved")).resolves.toBe("saved");
  await engine.close();
});

it("seals synchronous and asynchronous execution entry points for an idle shutdown", async () => {
  const { engine, runs } = fixture();
  engine.sealAdmission();
  expect(() => engine.startConversation(agent, "conversation", "snapshot", "hi", "")).toThrow(
    /closing/,
  );
  await expect(engine.dispatch({ id: "task" } as Task, agent)).rejects.toThrow(/closing/);
  await expect(engine.say({ agentId: agent.id }, "hi", [agent])).rejects.toThrow(/closing/);
  await expect(engine.wakeSupervisor(agent.id, "hi", [agent])).rejects.toThrow(/closing/);
  expect(runs.size).toBe(0);
  await engine.close();
});

it("follows an external unarchive while rejecting a delayed read from before archive committed", async () => {
  const { engine } = fixture();
  const oldRead = deferred(),
    write = deferred();
  let reads = 0;
  const observing = engine.readAgents(async () => {
    if (++reads === 1) {
      await oldRead.promise;
      return [agent];
    }
    return [{ ...agent, archived: true }];
  });
  const archived = engine.withAgentArchive(agent.id, () => write.promise);
  write.resolve();
  await archived;
  oldRead.resolve();
  expect((await observing)[0]?.archived).toBe(true);
  await expect(engine.say({ agentId: agent.id }, "old snapshot", [agent])).rejects.toThrow(
    /ARCHIVED/,
  );
  await engine.readAgents(async () => [{ ...agent, archived: false }]);
  // No CLI is launched: the next request passes archive admission and reaches
  // normal task eligibility, which refuses this deliberately missing task.
  await expect(engine.dispatch({ id: "missing" } as Task, agent)).rejects.not.toThrow(/ARCHIVED/);
  await engine.close();
});
