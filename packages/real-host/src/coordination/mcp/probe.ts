import type { McpCheckResult, McpServerRegistration, McpToolSummary } from "@align/contracts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { RpcClient } from "../../runtime/transport/rpc.js";
import { assertMcpServer } from "../../runtime/mcp.js";
import { redactCanaries } from "../../runtime/redact.js";
import type { McpServerSpec } from "../../runtime/types.js";
import { resolveReferences, validateLaunch } from "./registry.js";
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const versions = new Set(["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"]);
const MAX_BYTES = 4 * 1024 * 1024;
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : object(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
function safeTools(tools: unknown[], secrets: readonly string[]): McpToolSummary[] {
  const redact = (value: unknown) =>
    JSON.parse(redactCanaries(JSON.stringify(value), secrets)) as unknown;
  const names = new Set<string>();
  return tools.map((raw) => {
    const item = redact(raw);
    if (
      !object(item) ||
      typeof item.name !== "string" ||
      !item.name ||
      names.has(item.name) ||
      !object(item.inputSchema)
    )
      throw new Error("protocol");
    names.add(item.name);
    const schema = JSON.stringify(canonical(item.inputSchema));
    return {
      name: item.name,
      ...(typeof item.description === "string" ? { description: item.description } : {}),
      inputSchema: item.inputSchema,
      schemaDigest: createHash("sha256").update(schema).digest("hex"),
    };
  });
}
async function listAll(
  list: (cursor?: string) => Promise<{ tools?: unknown[]; nextCursor?: string | undefined }>,
): Promise<unknown[]> {
  const tools: unknown[] = [],
    cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 16; page++) {
    const result = await list(cursor);
    if (!Array.isArray(result.tools)) throw new Error("protocol");
    tools.push(...result.tools);
    if (tools.length > 256 || Buffer.byteLength(JSON.stringify(tools)) > MAX_BYTES)
      throw new Error("protocol");
    if (!result.nextCursor) return tools;
    if (typeof result.nextCursor !== "string" || cursors.has(result.nextCursor))
      throw new Error("protocol");
    cursors.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  throw new Error("protocol");
}
async function closeProbe(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (!pid) return;
  const alive = () => {
    try {
      process.kill(-pid, 0);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "EPERM";
    }
  };
  const signal = (sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig);
    } catch {
      child.kill(sig);
    }
  };
  child.stdin?.end();
  signal("SIGTERM");
  for (let i = 0; i < 10 && alive(); i++) await delay(20);
  if (alive()) signal("SIGKILL");
  for (let i = 0; i < 100 && alive(); i++) await delay(20);
  child.stdin?.destroy();
  child.stdout?.destroy();
  if (alive()) throw new Error("MCP probe cleanup failed");
}
async function stdio(
  spec: Extract<McpServerSpec, { command: string }>,
  root: string,
  signal: AbortSignal,
): Promise<unknown[]> {
  const childEnv = { ...process.env, ...spec.env };
  for (const key of Object.keys(childEnv))
    if (/^ALIGN_(?:TOKEN|BRIDGE_URL|MCP_LEASE_TOKEN|MCP_LEASE_URL)$/i.test(key))
      delete childEnv[key];
  const child = spawn(spec.command, [...spec.args], {
    cwd: root,
    env: childEnv,
    detached: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const rpc = new RpcClient(child.stdin!, child.stdout!, {
    notification: () => {},
    request: (_method, id) => rpc.respondError(id, "unsupported"),
    unusable: () => rpc.fail(new Error("protocol")),
  });
  child.on("error", () => rpc.fail(new Error("protocol")));
  child.on("close", () => rpc.fail(new Error("protocol")));
  let bytes = 0;
  child.stdout?.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > MAX_BYTES) rpc.fail(new Error("protocol"));
  });
  const abort = () => rpc.fail(new Error("timeout"));
  signal.addEventListener("abort", abort, { once: true });
  try {
    const response = await rpc.request<Record<string, unknown>>("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "align-check", version: "1" },
    });
    if (
      !object(response) ||
      typeof response.protocolVersion !== "string" ||
      !versions.has(response.protocolVersion) ||
      !object(response.capabilities) ||
      !object(response.serverInfo) ||
      typeof response.serverInfo.name !== "string" ||
      typeof response.serverInfo.version !== "string"
    )
      throw new Error("protocol");
    rpc.notify("notifications/initialized", {});
    if (response.capabilities.tools === undefined) return [];
    if (!object(response.capabilities.tools)) throw new Error("protocol");
    return await listAll((cursor) => rpc.request("tools/list", cursor ? { cursor } : {}));
  } finally {
    signal.removeEventListener("abort", abort);
    rpc.fail(new Error("closed"));
    await closeProbe(child);
  }
}
async function http(
  spec: Extract<McpServerSpec, { url: string }>,
  signal: AbortSignal,
  env: Readonly<Record<string, string | undefined>>,
): Promise<unknown[]> {
  if (spec.transport !== "http") throw new Error("unsupported-transport");
  const endpoint = new URL(spec.url),
    headers = { ...spec.headers, ...resolveReferences(spec.headerEnvRefs ?? {}, env) };
  const transport = new StreamableHTTPClientTransport(endpoint, {
    requestInit: { headers, redirect: "error" },
    fetch: async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.href);
      if (url.origin !== endpoint.origin) throw new Error("protocol");
      const response = await fetch(input, { ...init, signal, redirect: "error" });
      if (response.status === 401 || response.status === 403) throw new Error("auth");
      let bytes = 0;
      const body = response.body?.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength;
            if (bytes > MAX_BYTES) throw new Error("protocol");
            controller.enqueue(chunk);
          },
        }),
      );
      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    },
  });
  const client = new Client({ name: "align-check", version: "1" });
  try {
    // SDK 1.27.1 declares sessionId optional on Transport but a getter returning undefined on its own implementation.
    await client.connect(transport as unknown as Parameters<Client["connect"]>[0], { signal });
    if (!client.getServerCapabilities()?.tools) return [];
    return await listAll((cursor) => client.listTools(cursor ? { cursor } : {}, { signal }));
  } finally {
    await transport.terminateSession().catch(() => undefined);
    await client.close();
  }
}
export async function checkMcp(
  server: McpServerRegistration,
  root: string,
  timeoutMs = 3000,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<McpCheckResult> {
  const definition = server.definition;
  try {
    const spec: McpServerSpec =
      definition.transport === "stdio"
        ? {
            name: server.name,
            command: await validateLaunch(definition, root, env),
            args: definition.args,
            env: resolveReferences(definition.env, env),
          }
        : {
            name: server.name,
            transport: "http",
            url: definition.url,
            headers: resolveReferences(definition.headers, env),
          };
    return await checkMcpSpec(spec, root, timeoutMs, env);
  } catch {
    return {
      name: server.name,
      checkedAt: new Date().toISOString(),
      status: "error",
      error: "configuration",
    };
  }
}
export async function checkMcpSpec(
  spec: McpServerSpec,
  root: string,
  timeoutMs = 3000,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<McpCheckResult> {
  const base = { name: spec.name, checkedAt: new Date().toISOString() };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    assertMcpServer(spec);
    const secrets = !("command" in spec)
      ? Object.values({
          ...spec.headers,
          ...resolveReferences(spec.headerEnvRefs ?? {}, env),
        })
      : Object.values(spec.env);
    const raw = !("command" in spec)
      ? await http(spec, controller.signal, env)
      : await stdio(spec, root, controller.signal);
    const tools = safeTools(raw, secrets);
    return { ...base, status: "ready", toolCount: tools.length, tools };
  } catch (error) {
    const code = controller.signal.aborted
      ? "timeout"
      : error instanceof Error && ["auth", "unsupported-transport"].includes(error.message)
        ? (error.message as "auth" | "unsupported-transport")
        : "protocol";
    return {
      ...base,
      status: code === "unsupported-transport" ? "unsupported" : "error",
      error: code,
    };
  } finally {
    clearTimeout(timer);
  }
}
