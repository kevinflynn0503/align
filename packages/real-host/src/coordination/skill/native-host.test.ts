import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NativeSkills } from "./native.js";
import { makeBench, openHost, waitFor, type Bench } from "../engine/host.fixture.js";
import { readDaemonTasks } from "../../daemon/fake-daemon.fixture.js";
import type { DaemonTask } from "../../daemon/protocol.js";
import { RealHost } from "../../platform/real-host.js";
let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(async () => {
  await bench.dispose();
  vi.unstubAllEnvs();
});

test("a saved native Skill exclusion survives a Host restart and reaches the daemon task", async () => {
  // The daemon lists what the CLI finds by itself; here the user's own Claude skill.
  const skill = join(process.env.HOME!, ".claude/skills/review/SKILL.md");
  await mkdir(join(process.env.HOME!, ".claude/skills/review"), { recursive: true });
  const source = "---\nname: review\ndescription: Review\n---\nUser instruction\n";
  await writeFile(skill, source);
  const host = await openHost(bench, [
    {
      id: "native",
      name: "Native",
      provider: "claude-code",
      runtime: "claude",
      model: "",
      instructions: "",
      isolation: "shared",
    },
  ]);
  const inventory = await host.runtimeSkills!({
    runtimeId: "claude",
    expectedRepoRoot: bench.repo,
  });
  const item = inventory.items.find(
    (item) => item.name === "review" && item.ref.root === "provider",
  );
  expect(item).toBeDefined();
  const disabled = [item!.ref];
  const receipt = await host.updateAgent("native", { disabledRuntimeSkills: disabled }, bench.repo);
  expect(receipt.disabledRuntimeSkills).toEqual(disabled);
  await host.close();
  const restarted = new RealHost({
    stateDir: bench.stateDir,
    mcpShimPath: join(bench.dir, "shim/mcp-stdio.js"),
  });
  bench.hosts.push(restarted);
  await restarted.openProject(bench.repo);
  await restarted.updateAgent("native", { name: "Retained" }, bench.repo);
  expect(
    (await restarted.agents()).find((agent) => agent.id === "native")?.disabledRuntimeSkills,
  ).toEqual(disabled);
  const run = await restarted.say({ agentId: "native" }, "Read the repository.");
  await waitFor(async () =>
    Boolean((await restarted.runs()).find((r) => r.id === run.id)?.endedAt),
  );
  const launched = readDaemonTasks(bench.daemonLog).at(-1) as unknown as DaemonTask;
  expect(launched.agent.disabled_runtime_skills).toEqual([
    expect.objectContaining({
      provider: "claude",
      root: "provider",
      key: "review",
      name: "review",
    }),
  ]);
  expect(await readFile(skill, "utf8")).toBe(source);
}, 30000);

test("copying a daemon-discovered native Skill preserves executable scripts and binary assets", async () => {
  const home = join(bench.dir, "skill-home"),
    skillDir = join(home, ".claude", "skills", "bundle");
  await mkdir(join(skillDir, "scripts"), { recursive: true });
  await writeFile(
    join(skillDir, "SKILL.md"),
    "---\nname: bundle\ndescription: Binary & script\n---\nRun.\n",
  );
  await writeFile(join(skillDir, "scripts/run.sh"), "#!/bin/sh\necho ok\n");
  await chmod(join(skillDir, "scripts/run.sh"), 0o755);
  const bin = Buffer.from([0x00, 0x01, 0x7f, 0xff]);
  await writeFile(join(skillDir, "asset.bin"), bin);
  const native = new NativeSkills(bench.repo, {
    inventory: async () => ({
      supported: true,
      skills: [
        {
          key: "bundle",
          name: "bundle",
          source_path: skillDir,
          provider: "claude",
          root: "provider",
          can_disable: true,
          file_count: 3,
        },
      ],
      mcpServers: [],
      mcpSupported: true,
    }),
  });
  const discovered = await native.discover({ runtimeId: "claude", expectedRepoRoot: bench.repo });
  const item = discovered.items.find((entry) => entry.name === "bundle");
  expect(item).toBeDefined();
  const captured = await native.capture({
    type: "runtime",
    runtimeId: "claude",
    inventoryId: discovered.inventoryId,
    itemId: item!.id,
    expectedRepoRoot: bench.repo,
  });
  expect(captured.revision).toBe(item!.revision);
  expect((captured.modes.get("scripts/run.sh") ?? 0) & 0o111).toBeGreaterThan(0);
  expect(captured.files.get("asset.bin")?.equals(bin)).toBe(true);
});
