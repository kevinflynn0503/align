import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Bench, makeBench, openHost } from "./coordination/engine/host.fixture.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(async () => {
  await bench.dispose();
  vi.unstubAllEnvs();
});

// The fake daemon reads `~/.claude.json` the way Multica's runtime_mcp.go does.
it("discovers native MCP through the daemon without an Agent or leaking configuration secrets", async () => {
  const home = join(bench.dir, "private-discovery-home");
  await mkdir(home);
  vi.stubEnv("HOME", home);
  vi.stubEnv("CLAUDE_CONFIG_DIR", "");
  const path = join(home, ".claude.json");
  const raw = JSON.stringify({
    mcpServers: {
      docs: {
        type: "http",
        url: "https://example.com/mcp?token=private-url-canary",
        headers: { Authorization: "private-header-canary" },
      },
      local: {
        command: "never-execute-this-binary",
        args: ["private-argument-canary"],
        env: { TOKEN: "private-env-canary" },
      },
    },
  });
  await writeFile(path, raw);
  const host = await openHost(bench, []);
  const input = { runtimeId: "claude", expectedRepoRoot: bench.repo };
  expect(await host.agents()).toEqual([]);
  const result = await host.runtimeMcp(input);
  expect(result.items.map((item) => [item.name, item.transport])).toEqual([
    ["docs", "http"],
    ["local", "stdio"],
  ]);
  expect(JSON.stringify(result)).not.toMatch(/private-(url|header|argument|env)-canary/);
  expect(await readFile(path, "utf8")).toBe(raw);
  await expect(
    host.runtimeMcp({ ...input, expectedRepoRoot: join(bench.dir, "wrong") }),
  ).rejects.toThrow();
  await host.close(0);
  const reopened = await openHost(bench, []);
  expect((await reopened.runtimeMcp(input)).items).toEqual(result.items);
  await writeFile(path, "{malformed");
  const failed = await reopened.runtimeMcp(input);
  expect(failed.scope).toBe("unsupported");
  expect(failed.items).toEqual([]);
  expect(await readFile(path, "utf8")).toBe("{malformed");
});
