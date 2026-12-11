import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { RealHost } from "../../platform/real-host.js";
import { readDaemonTasks } from "../../daemon/fake-daemon.fixture.js";
import { setEnvFor } from "../../runtime/env-overrides.js";
import { ada, makeBench, openHost, runOf, waitFor, type Bench } from "./host.fixture.js";

let bench: Bench | undefined;
afterEach(async () => {
  await bench?.dispose();
  vi.unstubAllEnvs();
  setEnvFor("codex", null);
});

test("Agent metadata and named credential references survive clone, archive and a fresh Host configuration load", async () => {
  bench = makeBench();
  const home = join(bench.dir, "home");
  await mkdir(home);
  vi.stubEnv("HOME", home);
  vi.stubEnv("CODEX_HOME", home);
  const config = {
    ...ada,
    runtime: "codex",
    description: "Own the review",
    avatar: { kind: "emoji" as const, value: "🔎" },
    envRefs: { PROJECT_API_KEY: "SOURCE_CREDENTIAL" },
  };
  const host = await openHost(bench, [config]);
  await host.setRuntimeEnv("codex", {
    SOURCE_CREDENTIAL: "synthetic-credential-canary-86",
    PROVIDER_SETTING: "inherited",
  });
  await host.saveAgent({ ...config, id: "review-copy", name: "Review copy" });
  await host.updateAgent("ada", { archived: true });
  expect((await host.agents()).find((a) => a.id === "ada")).toMatchObject({
    ...config,
    runtime: "codex",
    archived: true,
  });
  await host.updateAgent("ada", { archived: false, avatar: null });
  await host.close();
  setEnvFor("codex", null);
  const reopened = new RealHost({
    stateDir: bench.stateDir,
    mcpShimPath: join(bench.dir, "shim/mcp-stdio.js"),
  });
  bench.hosts.push(reopened);
  await reopened.openProject(bench.repo);
  expect((await reopened.agents()).find((a) => a.id === "review-copy")).toMatchObject({
    description: config.description,
    avatar: config.avatar,
    envRefs: config.envRefs,
  });
  expect((await reopened.agents()).find((a) => a.id === "ada")).toMatchObject({
    description: config.description,
    avatar: null,
    envRefs: config.envRefs,
  });
  const yaml = await readFile(join(bench.repo, ".work/agents.yaml"), "utf8");
  expect(yaml).toContain("SOURCE_CREDENTIAL");
  expect(yaml).not.toContain("synthetic-credential-canary-86");
  const run = await reopened.say({ agentId: "ada" }, "inspect the controlled fixture");
  await waitFor(async () => Boolean((await runOf(reopened, run.id))?.endedAt));
  expect((await runOf(reopened, run.id))?.outcome).toBe("done");
  // The credential and the CLI's own settings reach the daemon as the agent's environment.
  const launched = readDaemonTasks(bench.daemonLog).at(-1) as {
    agent: { custom_env: Record<string, string> };
  };
  expect(launched.agent.custom_env).toMatchObject({
    PROJECT_API_KEY: "synthetic-credential-canary-86",
    PROVIDER_SETTING: "inherited",
  });
  const events = [];
  for await (const event of reopened.runStream(run.id)) events.push(event);
  expect(JSON.stringify(events)).not.toContain("synthetic-credential-canary-86");
  const launches = readDaemonTasks(bench.daemonLog).length;
  await reopened.updateAgent("ada", { envRefs: { PROJECT_API_KEY: "MISSING_SOURCE" } });
  const refused = await reopened.say({ agentId: "ada" }, "must fail before credential launch");
  await waitFor(async () => Boolean((await runOf(reopened, refused.id))?.endedAt));
  expect((await runOf(reopened, refused.id))?.outcome).toBe("failed");
  expect(readDaemonTasks(bench.daemonLog)).toHaveLength(launches);
});
