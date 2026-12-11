import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { PersonalAppSandbox, SlotRenderer } from "./client.js";
import { createPersonalAppHost } from "./host.js";
import { AlignPluginKernel, buildRuntimeApiCatalog } from "./index.js";

const tempDirs: string[] = [];

async function makeStateDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "align-plugin-kernel-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("@align/plugin-kernel", () => {
  it("registers plugins reversibly and disposes slots, tools, services, and effects in LIFO order", async () => {
    const kernel = new AlignPluginKernel();
    const trace: string[] = [];

    const provider = kernel.registerPlugin("clock-service", (ctx) => {
      ctx.provide("clock", { tick: () => 42 });
      ctx.effect(() => {
        trace.push("setup-1");
        return () => {
          trace.push("cleanup-1");
        };
      });
      ctx.effect(() => {
        trace.push("setup-2");
        return () => {
          trace.push("cleanup-2");
        };
      });
    });

    let injectedTick = 0;
    const consumer = kernel.registerPlugin({
      id: "focus-widget",
      inject: ["clock"],
      apply(ctx) {
        const clock = ctx.inject<{ tick: () => number }>("clock");
        injectedTick = clock?.tick() ?? 0;
        ctx.slot("channel-pinned-tab", { id: "focus-tab", order: 1 });
        ctx.tool({ name: "focus_status", description: "Read focus timer status" });
        return () => {
          trace.push("consumer-disposed");
        };
      },
    });

    expect(injectedTick).toBe(42);
    expect(kernel.entriesOfSlot("channel-pinned-tab")).toHaveLength(1);
    expect(kernel.activeTools().map((t) => t.name)).toEqual(["focus_status"]);

    await consumer.dispose();
    expect(kernel.entriesOfSlot("channel-pinned-tab")).toHaveLength(0);
    expect(kernel.activeTools()).toHaveLength(0);

    await provider.dispose();
    expect(kernel.getService("clock")).toBeUndefined();
    expect(trace).toEqual(["setup-1", "setup-2", "consumer-disposed", "cleanup-2", "cleanup-1"]);
    await kernel.dispose();
  });

  it("starts empty by default, seeds starter apps when requested, and hot-reloads disk edits via HMR", async () => {
    const emptyDir = await makeStateDir();
    const seededDir = await makeStateDir();
    const hmrEvents: string[] = [];

    const cleanHost = createPersonalAppHost({
      stateDir: emptyDir,
      hmrDebounceMs: 60,
      onChanged: (col) => hmrEvents.push(col),
    });
    const seededHost = createPersonalAppHost({
      stateDir: seededDir,
      seedDefaults: true,
      watchApps: false,
    });

    try {
      expect(await cleanHost.listApps()).toHaveLength(0);
      expect((await seededHost.listApps()).length).toBe(2);

      const saved = await cleanHost.saveApp({
        id: "sprint-radar",
        title: "Sprint Radar",
        sourceCode: "<div>v1</div>",
        slots: ["channel-pinned-tab", "channel-inspector"],
        permissions: ["read-work"],
        tools: [{ name: "radar_ping", description: "Inspect sprint radar" }],
      });
      expect(saved.entryUrl).toBe("align-app://sprint-radar/index.html");
      expect(cleanHost.activePluginTools().map((t) => t.name)).toEqual(["radar_ping"]);

      hmrEvents.length = 0;
      const reloaded = new Promise<void>((resolve) => {
        const check = setInterval(() => {
          if (hmrEvents.includes("personalApps")) {
            clearInterval(check);
            resolve();
          }
        }, 25);
      });

      await writeFile(
        join(emptyDir, "apps", "sprint-radar", "index.html"),
        "<div>v2-reloaded</div>",
        "utf8",
      );
      await reloaded;

      const updated = await cleanHost.listApps();
      expect(updated[0]?.sourceCode).toBe("<div>v2-reloaded</div>");
    } finally {
      await cleanHost.dispose();
      await seededHost.dispose();
    }
  });

  it("tags and untags #频道 bindings in app-bindings.yaml while keeping personal apps user-global", async () => {
    const stateDir = await makeStateDir();
    const host = createPersonalAppHost({ stateDir, watchApps: false });

    try {
      const app = await host.saveApp({
        id: "retro-board",
        title: "Retro Board",
        slots: ["channel-pinned-tab"],
      });

      await host.setAppChannels(app.manifest.id, "proj-alpha", ["#design", "#frontend", "#design"]);
      await host.setAppChannels(app.manifest.id, "proj-beta", ["#ops"]);

      const alphaApps = await host.listApps("proj-alpha");
      const betaApps = await host.listApps("proj-beta");
      expect(alphaApps[0]?.pinnedChannelIds).toEqual(["#design", "#frontend"]);
      expect(betaApps[0]?.pinnedChannelIds).toEqual(["#ops"]);

      const rawYaml = await readFile(join(stateDir, "app-bindings.yaml"), "utf8");
      const diskBindings = parseYaml(rawYaml) as Array<{ projectId: string; channelIds: string[] }>;
      expect(diskBindings).toHaveLength(2);

      await host.setAppChannels(app.manifest.id, "proj-alpha", []);
      const afterUntag = await host.listApps("proj-alpha");
      expect(afterUntag).toHaveLength(1);
      expect(afterUntag[0]?.pinnedChannelIds).toEqual([]);
    } finally {
      await host.dispose();
    }
  });

  it("leaves one example memory on the first visit only, even after it is deleted", async () => {
    const stateDir = await makeStateDir();
    const card = { title: "Example", body: "Reuse before writing new." };
    const host = createPersonalAppHost({ stateDir, watchApps: false });
    try {
      const seeded = await host.seedStarterMemory(card);
      expect(seeded?.title).toBe("Example");
      expect(await host.seedStarterMemory(card)).toBeNull();
      await host.removeMemory(seeded!.id);
    } finally {
      await host.dispose();
    }
    const reopened = createPersonalAppHost({ stateDir, watchApps: false });
    try {
      expect(await reopened.seedStarterMemory(card)).toBeNull();
      expect(await reopened.listMemories()).toEqual([]);
    } finally {
      await reopened.dispose();
    }
  });

  it("does not add an example to a person who already keeps memories", async () => {
    const host = createPersonalAppHost({ stateDir: await makeStateDir(), watchApps: false });
    try {
      await host.saveMemory({ title: "Mine", body: "Already here" });
      expect(await host.seedStarterMemory({ title: "Example", body: "x" })).toBeNull();
      expect((await host.listMemories()).map((m) => m.title)).toEqual(["Mine"]);
    } finally {
      await host.dispose();
    }
  });

  it("persists global and project-tagged memories in memories.yaml", async () => {
    const stateDir = await makeStateDir();
    const changes: string[] = [];
    const host = createPersonalAppHost({
      stateDir,
      watchApps: false,
      onChanged: (col) => changes.push(col),
    });

    try {
      const globalMem = await host.saveMemory({
        title: "Coding Convention",
        body: "Prefer explicit return types",
      });
      const alphaMem = await host.saveMemory({
        title: "Alpha Release Gate",
        body: "Run smoke suite",
        projectId: "proj-alpha",
        channelTag: "#release",
      });
      await host.saveMemory({
        title: "Beta Notes",
        body: "Separate rollout",
        projectId: "proj-beta",
      });

      expect((await host.listMemories()).length).toBe(3);
      const alphaVisible = await host.listMemories("proj-alpha");
      expect(alphaVisible.map((m) => m.id).sort()).toEqual([globalMem.id, alphaMem.id].sort());

      await host.removeMemory(alphaMem.id);
      const reloadedHost = createPersonalAppHost({ stateDir, watchApps: false });
      try {
        expect((await reloadedHost.listMemories("proj-alpha")).map((m) => m.id)).toEqual([
          globalMem.id,
        ]);
      } finally {
        await reloadedHost.dispose();
      }
      expect(changes.filter((c) => c === "memories").length).toBeGreaterThanOrEqual(4);
    } finally {
      await host.dispose();
    }
  });

  it("enforces read-work, write-work, storage, and network permissions in handleSandboxMessage", async () => {
    const stateDir = await makeStateDir();
    const createdTasks: string[] = [];
    const host = createPersonalAppHost({
      stateDir,
      watchApps: false,
      sandboxHandlers: {
        onReadWork: () => [{ id: "w-1", title: "Existing item" }],
        onCreateTask: (_appId, input) => {
          createdTasks.push(input.title);
          return { taskId: "t-99" };
        },
      },
    });

    try {
      await host.saveApp({
        id: "locked-notes",
        title: "Locked Notes",
        permissions: ["storage"],
      });

      const writeDenied = await host.handleSandboxMessage("locked-notes", {
        type: "align-app:request",
        requestId: "r-1",
        action: "createTask",
        payload: { title: "Unauthorized task" },
      });
      expect(writeDenied.ok).toBe(false);
      expect(writeDenied.error?.code).toBe("PERMISSION_DENIED");
      expect(writeDenied.error?.requiredPermission).toBe("write-work");
      expect(createdTasks).toHaveLength(0);

      const readDenied = await host.handleSandboxMessage("locked-notes", {
        requestId: "r-2",
        action: "readWork",
      });
      expect(readDenied.ok).toBe(false);
      expect(readDenied.error?.requiredPermission).toBe("read-work");

      const netDenied = await host.handleSandboxMessage("locked-notes", {
        requestId: "r-3",
        action: "fetch",
        payload: { url: "https://example.com" },
      });
      expect(netDenied.ok).toBe(false);
      expect(netDenied.error?.requiredPermission).toBe("network");

      const savedKv = await host.handleSandboxMessage("locked-notes", {
        requestId: "r-4",
        action: "setStorage",
        payload: { key: "draft", value: { count: 3 } },
      });
      expect(savedKv.ok).toBe(true);
      const loadedKv = await host.handleSandboxMessage("locked-notes", {
        requestId: "r-5",
        action: "getStorage",
        payload: { key: "draft" },
      });
      expect(loadedKv.ok).toBe(true);
      expect(loadedKv.result).toEqual({ count: 3 });

      await host.saveApp({
        id: "locked-notes",
        title: "Locked Notes",
        permissions: ["storage", "write-work", "read-work"],
      });
      const writeAllowed = await host.handleSandboxMessage("locked-notes", {
        requestId: "r-6",
        action: "createTask",
        payload: { title: "Authorized task" },
      });
      expect(writeAllowed.ok).toBe(true);
      expect(createdTasks).toEqual(["Authorized task"]);
    } finally {
      await host.dispose();
    }
  });

  it("provides the window.alignApp runtime API catalog and browser-safe client components", async () => {
    const stateDir = await makeStateDir();
    const host = createPersonalAppHost({ stateDir, watchApps: false });

    try {
      const catalog = host.apiCatalog();
      expect(catalog).toEqual(buildRuntimeApiCatalog());
      expect(catalog.guestGlobal).toBe("window.alignApp");
      expect(catalog.slots).toEqual([
        "channel-pinned-tab",
        "channel-inspector",
        "sidebar-personal-app",
        "global-page",
      ]);
      expect(catalog.hostMethods).toContain("createTask");
      expect(catalog.hostMethods).toContain("getStorage");
      expect(catalog.typesDts).toContain("interface AlignAppBridge");

      const app = await host.saveApp({ id: "preview-card", title: "Preview Card" });
      expect(createElement(PersonalAppSandbox, { app })).toBeTruthy();
      expect(createElement(SlotRenderer, { slot: "channel-pinned-tab" })).toBeTruthy();
    } finally {
      await host.dispose();
    }
  });

  it("imports local DSH plugin directories and warns on host-only backend imports", async () => {
    const stateDir = await makeStateDir();
    const pluginDir = join(stateDir, "src-dsh-ui");
    const backendDir = join(stateDir, "src-dsh-backend");
    await mkdir(pluginDir, { recursive: true });
    await mkdir(backendDir, { recursive: true });
    await writeFile(
      join(pluginDir, "package.json"),
      JSON.stringify({ name: "@dsh/focus-timer", version: "0.2.0", description: "Pomodoro view" }),
    );
    await writeFile(join(pluginDir, "index.html"), "<main>Focus Timer</main>");
    await writeFile(
      join(backendDir, "package.json"),
      JSON.stringify({ name: "dsh-host-hook", main: "index.js" }),
    );
    await writeFile(join(backendDir, "index.js"), `import { Context } from "cordis";\nexport {};`);

    const host = createPersonalAppHost({ stateDir, watchApps: false, seedDefaults: false });
    try {
      const uiResult = await host.importDshPlugin(pluginDir);
      expect(uiResult.app.manifest.id).toBe("focus-timer");
      expect(uiResult.app.manifest.version).toBe("0.2.0");
      expect(uiResult.warnings).toHaveLength(0);
      expect(uiResult.app.sourceCode).toContain("Focus Timer");

      const backendResult = await host.importDshPlugin(backendDir);
      expect(backendResult.app.manifest.id).toBe("dsh-host-hook");
      expect(backendResult.warnings.length).toBeGreaterThan(0);
      const listed = await host.listApps();
      expect(listed.map((a) => a.manifest.id).sort()).toEqual(["dsh-host-hook", "focus-timer"]);
    } finally {
      await host.dispose();
    }
  });
});
