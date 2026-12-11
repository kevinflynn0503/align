import type { Change } from "@align/contracts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DaemonHub } from "./daemon/hub.js";
import { daemonDriver } from "./daemon/runtime.js";
import { installFakeClis } from "./fake-clis.fixture.js";
import { RealHost } from "./platform/real-host.js";
import { envFor, setEnvFor } from "./runtime/env-overrides.js";
import { RuntimeInfoStore } from "./runtime/info.js";
import { RuntimeRegistry } from "./runtime/index.js";

/*
 * The settings page's runtimes: what Multica's daemon reports about each CLI
 * (the fake daemon of fake-daemon.setup.ts here), and the two settings a
 * person keeps per CLI — its binary and its variables.
 */

let dir: string;
const saved = { home: process.env.HOME, path: process.env.PATH };
const hosts: RealHost[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "align-runtime-info-"));
  mkdirSync(join(dir, "home"));
  installFakeClis(join(dir, "bin"));
  process.env.HOME = join(dir, "home");
  process.env.PATH = `${join(dir, "bin")}:${saved.path}`;
});

afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.close(0).catch(() => undefined)));
  process.env.HOME = saved.home;
  process.env.PATH = saved.path;
  delete process.env.ALIGN_CODEX_BIN;
  for (const key of ["claude", "codex"]) setEnvFor(key, null);
  rmSync(dir, { recursive: true, force: true });
});

const host = () => {
  const created = new RealHost({ stateDir: join(dir, "state") });
  hosts.push(created);
  return created;
};

describe("runtimes", () => {
  it("lists every catalog runtime as unprobed until asked, then reports what the daemon found", async () => {
    const first = host();
    const before = await first.runtimes();
    expect(before.map((r) => r.id)).toEqual(
      expect.arrayContaining(["claude", "codex", "acp:opencode", "oneshot:pi"]),
    );
    expect(new Set(before.map((r) => r.status))).toEqual(new Set(["unprobed"]));
    expect(before.find((r) => r.id === "acp:opencode")).toMatchObject({
      key: "opencode",
      name: "OpenCode",
      kind: "acp",
    });

    const changes: Change[] = [];
    first.subscribe((c) => changes.push(c));
    const probed = await first.probeRuntimes(["claude", "codex", "oneshot:pi"]);
    expect(probed.map((r) => [r.id, r.status, r.version])).toEqual([
      ["claude", "ready", "2.1.220 (Claude Code)"],
      ["codex", "ready", "codex-cli 0.153.4"],
      ["oneshot:pi", "missing", undefined],
    ]);
    expect(probed[0]?.modelCatalog?.map((m) => m.id)).toContain("claude-sonnet-4-6");
    expect(probed[0]?.efforts).toContain("high");
    // The daemon reports levels as {value, label}; the catalog carries the CLI's own words.
    expect(probed[0]?.modelCatalog?.[0]?.efforts).toEqual(["low", "medium", "high"]);
    expect(probed[0]?.probedAt).toBeTruthy();
    expect(changes).toContainEqual({
      collection: "runtimes",
      ids: ["claude", "codex", "oneshot:pi"],
    });
    expect((await first.runtimes()).find((r) => r.id === "acp:opencode")?.status).toBe("unprobed");
  }, 30_000);

  it("keeps a CLI's binary and variables across a restart; a new binary reaches the daemon", async () => {
    const pinned = join(dir, "pinned-codex");
    writeFileSync(pinned, `#!/usr/bin/env node\n// ALIGN_FAKE\nconsole.log("codex-cli 9.9.9");\n`, {
      mode: 0o755,
    });
    const first = host();
    expect((await first.probeRuntimes(["codex"]))[0]?.version).toBe("codex-cli 0.153.4");
    await first.setRuntimeBinary("codex", pinned);
    expect(process.env.ALIGN_CODEX_BIN).toBe(pinned);
    expect((await first.probeRuntimes(["codex"]))[0]?.version).toBe("codex-cli 9.9.9");
    await first.setRuntimeEnv("claude", { PROXY_FOR_CLAUDE: "on", " ": "dropped" });
    await first.close(0);

    delete process.env.ALIGN_CODEX_BIN;
    setEnvFor("claude", null);
    const second = host();
    const list = await second.runtimes();
    expect(list.find((r) => r.id === "codex")).toMatchObject({
      status: "unprobed",
      binaryOverride: pinned,
    });
    expect(list.find((r) => r.id === "claude")?.env).toEqual({ PROXY_FOR_CLAUDE: "on" });
    expect(process.env.ALIGN_CODEX_BIN).toBe(pinned);
    expect(envFor("claude")).toEqual({ PROXY_FOR_CLAUDE: "on" });

    await second.setRuntimeBinary("codex", null);
    await second.setRuntimeEnv("claude", null);
    expect(process.env.ALIGN_CODEX_BIN).toBeUndefined();
    expect(envFor("claude")).toEqual({});
    const cleared = await second.runtimes();
    expect(cleared.find((r) => r.id === "codex")?.binaryOverride).toBeUndefined();
    expect(cleared.find((r) => r.id === "claude")?.env).toBeUndefined();
    await expect(second.setRuntimeEnv("acp:nope", { A: "1" })).rejects.toThrow(/unknown runtime/);
  }, 60_000);

  it("keeps live settings on failed persistence and allows a later retry", async () => {
    const hub = new DaemonHub({ stateDir: dir });
    const store = new RuntimeInfoStore(new RuntimeRegistry(daemonDriver(hub)), dir);
    await store.list();
    mkdirSync(join(dir, "runtimes.json"));
    await expect(store.setBinary("codex", "/must-not-apply")).rejects.toThrow();
    expect(process.env.ALIGN_CODEX_BIN).toBeUndefined();
    expect((await store.list()).find((row) => row.id === "codex")?.binaryOverride).toBeUndefined();
    rmSync(join(dir, "runtimes.json"), { recursive: true });
    await store.setBinary("codex", "/recovered");
    expect(
      (await new RuntimeInfoStore(new RuntimeRegistry(daemonDriver(hub)), dir).list()).find(
        (row) => row.id === "codex",
      )?.binaryOverride,
    ).toBe("/recovered");
    await hub.close();
  });

  it("turns a probe that does not answer into an error row without holding the others", async () => {
    const hub = new DaemonHub({ stateDir: dir });
    const registry = new RuntimeRegistry(daemonDriver(hub));
    const store = new RuntimeInfoStore(registry, join(dir, "state"), { timeoutMs: 200 });
    registry.byId("codex").probe = () => new Promise(() => {});
    registry.byId("claude").probe = async () => ({
      kind: "sidecar",
      key: "claude",
      status: "ready",
    });
    const rows = await store.probe(["codex", "claude"]);
    expect(rows.map((r) => r.status)).toEqual(["error", "ready"]);
    expect(rows[0]?.message).toMatch(/timed out/);
    await expect(store.setBinary("acp:nope", "/x")).rejects.toThrow(/unknown runtime/);
    await hub.close();
  });
});
