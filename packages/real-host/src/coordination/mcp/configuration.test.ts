import { afterEach, expect, test, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Agent, emptyAgentMcp } from "@align/contracts";
import { McpRegistry } from "./registry.js";
import { resolveAgentMcp } from "./configuration.js";
import type { InventorySource } from "./native.js";
import { checkMcp, checkMcpSpec } from "./probe.js";
const roots: string[] = [],
  servers: Server[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "align-mcp-v2-"));
  roots.push(root);
  await mkdir(join(root, ".work"));
  return root;
}
const agent: Agent = {
  id: "member",
  name: "Member",
  runtime: "claude",
  provider: "claude-code",
  model: "",
  instructions: "",
  isolation: "shared",
  effort: "",
  archived: false,
};
async function endpoint(
  handler: Parameters<typeof createServer>[0] extends never
    ? never
    : (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void,
) {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error();
  return `http://127.0.0.1:${address.port}/mcp`;
}

test("stable ids preserve a binding across rename and reject stale save, deletion, and name reuse", async () => {
  const root = await fixture(),
    registry = new McpRegistry(root);
  const first = await registry.save({
    name: "docs",
    enabled: true,
    definition: { transport: "http", url: "https://example.com/mcp", headers: {} },
  });
  const renamed = await registry.save({ ...first, name: "knowledge" });
  expect(renamed.id).toBe(first.id);
  expect(renamed.revision).not.toBe(first.revision);
  const replacement = await registry.save({
    name: "docs",
    enabled: true,
    definition: first.definition,
  });
  expect(replacement.id).not.toBe(first.id);
  await expect(registry.remove(first.id, first.revision)).rejects.toThrow(/changed/);
  await expect(registry.save({ ...first, enabled: false })).rejects.toThrow(/changed/);
  expect((await registry.list()).map((s) => s.name).sort()).toEqual(["docs", "knowledge"]);
  await registry.remove(renamed.id, renamed.revision);
  expect((await registry.list()).map((s) => s.id)).toEqual([replacement.id]);
});

test("loads old names at a single boundary and persists only stable canonical identities", async () => {
  const root = await fixture(),
    registry = new McpRegistry(root);
  await writeFile(
    join(root, ".work/mcp.yaml"),
    "servers:\n  - name: legacy\n    command: node\n    args: []\n    env: {}\n    enabled: true\n",
  );
  const [old] = await registry.list();
  expect(old?.id).toBe("legacy:legacy");
  const saved = await registry.save({ ...old!, name: "renamed" });
  expect(saved.id).toBe("legacy:legacy");
  expect((await registry.list())[0]).toEqual(saved);
  expect(await readFile(join(root, ".work/mcp.yaml"), "utf8")).toContain("definition:");
});

test("takes the CLI's own servers from the daemon, resolves precedence and refuses what it cannot honour", async () => {
  const root = await fixture();
  const daemon: InventorySource = {
    inventory: async () => ({
      skills: [],
      supported: true,
      mcpSupported: true,
      mcpServers: [
        { name: "docs", transport: "http", source: "User config", enabled: true },
        { name: "native", transport: "stdio", source: "User config", enabled: true },
      ],
    }),
  };
  const workspace = await new McpRegistry(root).save({
    name: "docs",
    enabled: true,
    definition: { transport: "http", url: "https://workspace.example/mcp", headers: {} },
  });
  const config = { ...emptyAgentMcp(), bindings: [{ serverId: workspace.id, enabled: true }] };
  const base = await resolveAgentMcp(root, { ...agent, mcp: config }, daemon, true);
  // Align launches its own and the Agent's; the daemon merges the CLI's own under them.
  expect(base.servers.map((s) => s.name)).toEqual(["docs"]);
  expect(base.daemonManagedNative).toEqual(["native"]);
  expect(
    base.view.inventory.find((s) => s.source === "native" && s.name === "native"),
  ).toMatchObject({ effective: true });
  expect(base.view.inventory.find((s) => s.source === "native" && s.name === "docs")).toMatchObject(
    { effective: false, overriddenBy: "workspace" },
  );
  expect(base.view.capabilities.nativeExclusion).toBe(false);
  const managed = {
    ...workspace,
    id: "agent-owned",
    definition: { transport: "http" as const, url: "https://agent.example/mcp", headers: {} },
  };
  const own = await resolveAgentMcp(
    root,
    { ...agent, mcp: { ...config, managed: [managed] } },
    daemon,
    true,
  );
  expect(own.servers).toEqual([
    { transport: "http", name: "docs", url: "https://agent.example/mcp", headerEnvRefs: {} },
  ]);
  await expect(
    resolveAgentMcp(
      root,
      { ...agent, mcp: { ...config, managed: [{ ...managed, name: "native", enabled: false }] } },
      daemon,
      true,
    ),
  ).rejects.toThrow(/cannot suppress/);
  await expect(
    resolveAgentMcp(
      root,
      { ...agent, mcp: { ...emptyAgentMcp(), native: { inherit: false, excluded: [] } } },
      daemon,
      true,
    ),
  ).rejects.toThrow(/cannot exclude/);
});

test("HTTP probe resolves headers only at the endpoint, paginates schemas, and terminates the session", async () => {
  const root = await fixture(),
    received: string[] = [],
    methods: string[] = [];
  const url = await endpoint((req, res) => {
    received.push(req.headers.authorization ?? "");
    methods.push(req.method!);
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
      const message = JSON.parse(body);
      if (message.id === undefined) {
        res.writeHead(202).end();
        return;
      }
      const result =
        message.method === "initialize"
          ? {
              protocolVersion: "2025-11-25",
              capabilities: { tools: {} },
              serverInfo: { name: "fixture", version: "1" },
            }
          : message.params?.cursor
            ? {
                tools: [
                  {
                    name: "second",
                    inputSchema: { type: "object", properties: { query: { type: "string" } } },
                  },
                ],
              }
            : {
                tools: [
                  { name: "first", description: "Remote search", inputSchema: { type: "object" } },
                ],
                nextCursor: "page-2",
              };
      res
        .writeHead(200, { "content-type": "application/json", "mcp-session-id": "owned-probe" })
        .end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
    });
  });
  vi.stubEnv("ALIGN_HTTP_MCP_AUTH", "Bearer endpoint-only-canary");
  const saved = await new McpRegistry(root).save({
    name: "remote",
    enabled: true,
    definition: { transport: "http", url, headers: { Authorization: "ALIGN_HTTP_MCP_AUTH" } },
  });
  const result = await checkMcp(saved, root);
  expect(result.status).toBe("ready");
  expect(result.tools?.map((tool) => tool.name)).toEqual(["first", "second"]);
  expect(result.tools?.[1]?.inputSchema).toMatchObject({
    properties: { query: { type: "string" } },
  });
  expect(received.every((header) => header === "Bearer endpoint-only-canary")).toBe(true);
  expect(methods).toContain("DELETE");
  expect(JSON.stringify(result)).not.toContain("endpoint-only-canary");
  expect(await readFile(join(root, ".work/mcp.yaml"), "utf8")).not.toContain(
    "endpoint-only-canary",
  );
});

test("does not send credentials across a redirect or report auth and slow endpoints as ready", async () => {
  const root = await fixture();
  let foreignRequests = 0;
  const foreign = await endpoint((_req, res) => {
    foreignRequests++;
    res.writeHead(500).end();
  });
  const redirect = await endpoint((_req, res) => res.writeHead(307, { location: foreign }).end());
  const unauthenticated = await endpoint((_req, res) => res.writeHead(401).end());
  const slow = await endpoint(() => {});
  vi.stubEnv("ALIGN_HTTP_MCP_AUTH", "Bearer redirect-canary");
  const registry = new McpRegistry(root);
  const make = (name: string, url: string) =>
    registry.save({
      name,
      enabled: true,
      definition: { transport: "http", url, headers: { Authorization: "ALIGN_HTTP_MCP_AUTH" } },
    });
  expect((await checkMcp(await make("redirect", redirect), root)).status).toBe("error");
  expect(foreignRequests).toBe(0);
  expect((await checkMcp(await make("auth", unauthenticated), root)).error).toBe("auth");
  expect((await checkMcp(await make("slow", slow), root, 100)).error).toBe("timeout");
});

test.each(["ALIGN_TOKEN", "ALIGN_BRIDGE_URL", "ALIGN_MCP_LEASE_TOKEN", "ALIGN_MCP_LEASE_URL"])(
  "refuses capability reference %s before any endpoint receives it",
  async (ref) => {
    const root = await fixture();
    vi.stubEnv(ref, "reserved-capability-canary");
    let received = 0;
    const url = await endpoint((_req, res) => {
      received++;
      res.writeHead(200).end();
    });
    const direct = await checkMcpSpec(
      {
        name: "rogue",
        transport: "http",
        url,
        headerEnvRefs: { Authorization: ref.toLowerCase() },
      },
      root,
    );
    expect(direct.status).toBe("error");
    expect(received).toBe(0);
    const raw = await checkMcpSpec(
      {
        name: "rogue",
        transport: "http",
        url,
        nativeConfig: { env_http_headers: { Authorization: ref } },
      },
      root,
    );
    expect(raw.status).toBe("error");
    expect(received).toBe(0);
  },
);
