import { afterEach, expect, test, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RealHost } from "../../platform/real-host.js";
import { emptyAgentMcp } from "@align/contracts";
import { readDaemonTasks } from "../../daemon/fake-daemon.fixture.js";
import type { DaemonTask } from "../../daemon/protocol.js";
const roots: string[] = [],
  hosts: RealHost[] = [],
  servers: Server[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.close()));
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function allText(root: string): Promise<string> {
  return (
    await Promise.all(
      (await readdir(root, { withFileTypes: true }))
        .filter((e) => e.name !== ".git")
        .map((e) =>
          e.isDirectory() ? allText(join(root, e.name)) : readFile(join(root, e.name), "utf8"),
        ),
    )
  ).join("\n");
}

async function prepare() {
  const root = await mkdtemp(join(tmpdir(), "align-mcp-host-"));
  roots.push(root);
  const repo = join(root, "repo"),
    home = join(root, "home"),
    state = join(root, "state");
  await mkdir(repo);
  await mkdir(home);
  execFileSync("git", ["init", "-q", repo]);
  vi.stubEnv("HOME", home);
  vi.stubEnv("XDG_CONFIG_HOME", join(home, ".config"));
  vi.stubEnv("ALIGN_HTTP_PROOF", "Bearer host-private-canary");
  const daemonLog = join(root, "daemon.jsonl");
  vi.stubEnv("ALIGN_FAKE_DAEMON_CANNED", "opencode");
  vi.stubEnv("ALIGN_FAKE_DAEMON_LOG", daemonLog);
  let authenticated = 0;
  const endpoint = createServer((req, res) => {
    if (req.headers.authorization === "Bearer host-private-canary") authenticated++;
    if (req.method === "GET") {
      res.writeHead(405).end();
      return;
    }
    if (req.method === "DELETE") {
      res.writeHead(204).end();
      return;
    }
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const m = JSON.parse(body);
      if (m.id === undefined) {
        res.writeHead(202).end();
        return;
      }
      const result =
        m.method === "initialize"
          ? {
              protocolVersion: "2025-11-25",
              capabilities: { tools: {} },
              serverInfo: { name: "local", version: "1" },
            }
          : {
              tools: [
                {
                  name: "search",
                  inputSchema: { type: "object", properties: { query: { type: "string" } } },
                },
              ],
            };
      res
        .writeHead(200, { "content-type": "application/json", "mcp-session-id": "host-proof" })
        .end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }));
    });
  });
  servers.push(endpoint);
  await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
  const address = endpoint.address();
  if (!address || typeof address === "string") throw new Error();
  const url = `http://127.0.0.1:${address.port}/mcp`;
  let host = new RealHost({ stateDir: state });
  hosts.push(host);
  await host.openProject(repo);
  return { host, repo, home, state, daemonLog, url, authenticated: () => authenticated };
}

test("public Host confirms assignments, source override, checking, native execution configuration and cleanup without exposing credentials", async () => {
  const fixture = await prepare();
  let host = fixture.host;
  const { repo, state, daemonLog, url } = fixture;
  const registered = await host.saveMcpServer(
    {
      name: "docs",
      enabled: true,
      definition: { transport: "http", url, headers: { Authorization: "ALIGN_HTTP_PROOF" } },
    },
    repo,
  );
  await host.saveAgent(
    {
      id: "member",
      name: "Member",
      provider: "opencode",
      runtime: "acp:opencode",
      model: "",
      instructions: "",
      isolation: "shared",
    },
    repo,
  );
  let view = await host.agentMcp("member", repo);
  view = await host.setAgentMcp(
    "member",
    { ...emptyAgentMcp(), bindings: [{ serverId: registered.id, enabled: true }] },
    repo,
    view.revision,
  );
  await expect(host.setAgentMcp("member", emptyAgentMcp(), repo, "stale")).rejects.toThrow();
  await expect(host.removeMcpServer(registered.id, repo, registered.revision)).rejects.toThrow(
    /bound/,
  );
  const renamed = await host.saveMcpServer({ ...registered, name: "knowledge" }, repo);
  view = await host.agentMcp("member", repo);
  expect(view.inventory.find((row) => row.id === registered.id)).toMatchObject({
    name: "knowledge",
    effective: true,
  });
  await expect(
    host.checkMcpServer(
      { source: "workspace", serverId: registered.id, revision: registered.revision },
      repo,
    ),
  ).rejects.toThrow(/changed/);
  const checked = await host.checkMcpServer(
    { source: "effective", agentId: "member", name: "knowledge", revision: view.revision },
    repo,
  );
  expect(checked.status).toBe("ready");
  expect(checked.tools?.[0]?.inputSchema).toMatchObject({
    properties: { query: { type: "string" } },
  });
  expect(fixture.authenticated()).toBeGreaterThan(0);
  const run = await host.say({ agentId: "member" }, "controlled configuration acceptance");
  await expect
    .poll(async () => (await host.runs()).find((r) => r.id === run.id)?.outcome)
    .toBe("done");
  // The daemon gets the resolved header in the task, the only place the value travels.
  const launched = readDaemonTasks(daemonLog).at(-1) as unknown as DaemonTask;
  expect(launched.agent.mcp_config?.mcpServers.knowledge).toEqual({
    type: "http",
    url,
    headers: { Authorization: "Bearer host-private-canary" },
  });
  expect(Object.keys(launched.agent.mcp_config?.mcpServers ?? {})).toContain("align");
  expect(JSON.stringify([view, checked])).not.toContain("host-private-canary");
  expect(await allText(join(repo, ".work"))).not.toContain("host-private-canary");
  expect(await allText(state)).not.toContain("host-private-canary");
  await host.close();
  host = new RealHost({ stateDir: state });
  hosts.push(host);
  await host.openProject(repo);
  view = await host.agentMcp("member", repo);
  expect(view.config.bindings).toEqual([{ serverId: registered.id, enabled: true }]);
  await host.setAgentMcp("member", { ...view.config, bindings: [] }, repo, view.revision);
  await host.removeMcpServer(renamed.id, repo, renamed.revision);
  expect(await host.mcpServers()).toEqual([]);
  await host.close();
  const evidence = process.env.ALIGN_MCP_PROOF_DIR;
  if (evidence) {
    await mkdir(evidence, { recursive: true });
    await writeFile(
      join(evidence, "host-roundtrip.json"),
      JSON.stringify(
        {
          runId: run.id,
          serverId: registered.id,
          renamedServerId: renamed.id,
          checked: { status: checked.status, toolCount: checked.toolCount },
          authenticatedRequests: fixture.authenticated(),
          modelCalls: 0,
        },
        null,
        2,
      ),
    );
  }
});
