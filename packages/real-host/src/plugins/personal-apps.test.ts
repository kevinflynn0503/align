import type { Area, Project, Task, TaskInput } from "@align/contracts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

import { createRegistry } from "../coordination/tools/commands/index.js";
import type { CommandContext, HostCallbacks } from "../coordination/tools/registry.js";
import { stubHost } from "../coordination/tools/stub-host.fixture.js";
import { PersonalAppsHost } from "./index.js";
import { appWorkHandlers } from "./work-bridge.js";

let stateDir: string;
const hosts: PersonalAppsHost[] = [];
const open = () => {
  const host = new PersonalAppsHost({ stateDir, watchApps: false });
  hosts.push(host);
  return host;
};
beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "align-apps-"));
});
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((h) => h.dispose()));
  await rm(stateDir, { recursive: true, force: true });
});

const area = (id: string, parentId: string | null = null) => ({ id, title: id, parentId }) as Area;

function ctxFor(apps: PersonalAppsHost): CommandContext {
  const host: HostCallbacks = stubHost({
    areaList: [area("ch-core")],
    personalApps: (projectId) => apps.personalApps(projectId),
    savePersonalApp: (input) => apps.savePersonalApp(input),
    removePersonalApp: (appId) => apps.removePersonalApp(appId),
    setPersonalAppChannels: (appId, projectId, channelIds) =>
      apps.setPersonalAppChannels(appId, projectId, channelIds),
  });
  return {
    runId: "run-1",
    agentId: "lead",
    taskId: null,
    agentName: "Lead",
    language: "en",
    project: { id: "p1" } as Project,
    deps: { host } as CommandContext["deps"],
  };
}

test("an Agent registers an app with app.save and pins it with app.pin", async () => {
  const apps = open();
  const registry = createRegistry();
  const lead = ctxFor(apps);

  const saved = (await registry.run(lead, "app_save", {
    id: "standup",
    title: "Standup",
    sourceCode: "<!doctype html><html><head></head><body>hi</body></html>",
    permissions: ["storage", "write-work"],
  })) as { created: boolean };
  expect(saved.created).toBe(true);
  await registry.run(lead, "app.pin", { appId: "standup", channels: ["ch-core"] });

  const [app] = await open().personalApps("p1");
  expect(app?.manifest).toMatchObject({ id: "standup", permissions: ["storage", "write-work"] });
  expect(app?.pinnedChannelIds).toEqual(["ch-core"]);

  await expect(
    registry.run(lead, "app.save", { id: "standup", title: "S", slots: ["nowhere"] }),
  ).rejects.toMatchObject({ code: "bad_args" });
  await expect(
    registry.run(lead, "app.pin", { appId: "standup", channels: ["ghost"] }),
  ).rejects.toMatchObject({ code: "bad_args" });
  expect(await registry.run(ctxFor(apps), "app.list", {})).toMatchObject({
    apps: [{ id: "standup", pinnedChannelIds: ["ch-core"] }],
  });
});

test("app storage persists across Host instances and work calls stay inside the channel", async () => {
  const first = open();
  await first.savePersonalApp({
    id: "notes",
    title: "Notes",
    sourceCode: "<p>n</p>",
    permissions: ["storage", "read-work", "write-work"],
  });
  const set = await first.personalAppRequest("notes", {
    action: "setStorage",
    payload: { key: "items", value: ["a"] },
  });
  expect(set.ok).toBe(true);
  const got = await open().personalAppRequest("notes", {
    action: "getStorage",
    payload: { key: "items" },
  });
  expect(got.result).toEqual(["a"]);

  const created: TaskInput[] = [];
  const project = {
    areas: async () => [area("ch"), area("ch-sub", "ch"), area("other")],
    tasks: async () =>
      [
        { id: "t1", title: "in", status: "todo", areaId: "ch-sub" },
        { id: "t2", title: "out", status: "todo", areaId: "other" },
      ] as Task[],
    createTask: async (input: TaskInput) => {
      created.push(input);
      return { id: "t3" } as Task;
    },
  };
  const handlers = appWorkHandlers(project, { channelId: "ch" });
  const read = await first.personalAppRequest("notes", { action: "readWork" }, handlers);
  expect(read.result).toEqual([{ id: "t1", title: "in", status: "todo", channelId: "ch-sub" }]);
  const task = await first.personalAppRequest(
    "notes",
    { action: "createTask", payload: { title: "Follow up" } },
    handlers,
  );
  expect(task.result).toMatchObject({ taskId: "t3" });
  expect(created).toEqual([{ title: "Follow up", areaId: "ch" }]);

  const denied = await first.personalAppRequest("notes", {
    action: "fetch",
    payload: { url: "https://example.com" },
  });
  expect(denied.error).toMatchObject({ code: "PERMISSION_DENIED", requiredPermission: "network" });
});
