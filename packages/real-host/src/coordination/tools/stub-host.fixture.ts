import type { Agent, Area, Project, Run, TimelineEvent, Task } from "@align/contracts";

import type { HostCallbacks } from "./registry.js";

/*
 * A HostCallbacks made of in-memory lists, for tests that exercise the command
 * registry without opening a repository. Every callback a test does not
 * override throws, so a command that quietly reaches for the Host is visible.
 */

export interface StubOverrides extends Partial<Omit<HostCallbacks, "project">> {
  project?: () => Project | null;
  taskList?: readonly Task[];
  areaList?: readonly Area[];
  agentList?: readonly Agent[];
  timeline?: readonly (TimelineEvent & { runId: string })[];
}

const unsupported = (name: string) => () => Promise.reject(new Error(`stub: ${name}`));

export function stubHost(overrides: StubOverrides = {}): HostCallbacks {
  const { project, taskList, areaList, agentList, timeline, ...rest } = overrides;
  const base: HostCallbacks = {
    project: async () => project?.() ?? null,
    tasks: async () => taskList ?? [],
    areas: async () => areaList ?? [],
    agents: async () => agentList ?? [],
    taskTimeline: async () => timeline ?? [],
    createTask: unsupported("createTask") as HostCallbacks["createTask"],
    updateTask: unsupported("updateTask") as HostCallbacks["updateTask"],
    saveArea: unsupported("saveArea") as HostCallbacks["saveArea"],
    dispatch: unsupported("dispatch") as unknown as (taskId: string) => Promise<Run>,
    say: unsupported("say") as unknown as HostCallbacks["say"],
    stopRun: unsupported("stopRun") as HostCallbacks["stopRun"],
    readFile: unsupported("readFile") as HostCallbacks["readFile"],
    writeFile: unsupported("writeFile") as unknown as HostCallbacks["writeFile"],
    saveChannelPin: unsupported("saveChannelPin") as HostCallbacks["saveChannelPin"],
    removeChannelPin: unsupported("removeChannelPin") as HostCallbacks["removeChannelPin"],
    pluginApiCatalog: async () => ({
      version: "1",
      slots: [],
      hostMethods: [],
      guestGlobal: "window.alignApp",
      typesDts: "",
    }),
    globalMemories: async () => [],
    saveGlobalMemory: unsupported("saveGlobalMemory") as NonNullable<
      HostCallbacks["saveGlobalMemory"]
    >,
  };
  return { ...base, ...rest };
}
