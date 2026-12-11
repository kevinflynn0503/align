/*
 * Standalone MCP server over stdio. CLIs spawn `node mcp-stdio.js`; every
 * tools/call is forwarded to the AgentBridge over loopback HTTP using the
 * token in ALIGN_TOKEN. Keep this file dependency-free: it runs inside the
 * agent's process tree, not inside Electron.
 *
 * The tool list is `GET /commands` rendered with each command's `mcpName` and
 * JSON schema, so the MCP tools are exactly the `align` CLI's commands
 * (docs/product/32 §7.3) and carry no text of this file's own. Requests go
 * out over node:http rather than fetch because `task ask` and `task wait`
 * park for tens of minutes, well past undici's default header timeout.
 */
import { request } from "node:http";
import { createInterface } from "node:readline";

const url = process.env.ALIGN_BRIDGE_URL;
const token = process.env.ALIGN_TOKEN;

interface Request {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

interface Descriptor {
  name: string;
  mcpName: string;
  describe: { zh: string; en: string };
  schema: Record<string, unknown>;
}

function reply(id: Request["id"], result: unknown): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}
function fail(id: Request["id"], code: number, message: string): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

/** One loopback call with no timeout of its own; the bridge decides how long to park. */
function call(path: string, body: unknown): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const target = new URL(path, url);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname,
        method: payload === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          "x-align-token": token ?? "",
          ...(payload === undefined ? {} : { "content-length": Buffer.byteLength(payload) }),
        },
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (data += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(data) as Record<string, unknown>);
          } catch {
            reject(new Error(data.slice(0, 200) || `HTTP ${res.statusCode}`));
          }
        });
      },
    );
    req.setTimeout(0);
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

let tools: unknown[] | null = null;
async function listTools(): Promise<unknown[]> {
  if (tools) return tools;
  if (!url || !token) return [];
  const body = (await call("/commands", undefined)) as {
    commands?: Descriptor[];
    language?: "zh" | "en";
  };
  // Tool descriptions are read by the agent: English, like every Skill, whatever the project language.
  const language = "en";
  tools = (body.commands ?? []).map((descriptor) => ({
    name: descriptor.mcpName,
    description: descriptor.describe[language],
    inputSchema: descriptor.schema ?? { type: "object", properties: {} },
  }));
  return tools;
}

async function callTool(
  name: string,
  args: unknown,
): Promise<{ result?: unknown; error?: unknown }> {
  if (!url || !token) return { error: "bridge not configured" };
  return call("/command", { name, args }) as Promise<{ result?: unknown; error?: unknown }>;
}

/** The bridge phrases its errors in the project's language; keep both halves. */
function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  const e = error as { message?: string; hint?: string };
  return [e.message, e.hint].filter(Boolean).join("\n");
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let req: Request;
  try {
    req = JSON.parse(line) as Request;
  } catch {
    return;
  }
  void handle(req);
});

async function handle(req: Request): Promise<void> {
  const id = req.id ?? null;
  switch (req.method) {
    case "initialize":
      return reply(id, {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "align", version: "1.0.0" },
      });
    case "notifications/initialized":
    case "notifications/cancelled":
      return;
    case "ping":
      return reply(id, {});
    // OpenCode asks for prompts and resources on connect; an empty list is the honest answer.
    case "prompts/list":
      return reply(id, { prompts: [] });
    case "resources/list":
      return reply(id, { resources: [] });
    case "tools/list":
      try {
        return reply(id, { tools: await listTools() });
      } catch (error) {
        return fail(id, -32000, (error as Error).message);
      }
    case "tools/call": {
      const name = String(req.params?.name ?? "");
      const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const out = await callTool(name, args);
        if (out.error)
          return reply(id, {
            content: [{ type: "text", text: errorText(out.error) }],
            isError: true,
          });
        return reply(id, {
          content: [
            {
              type: "text",
              text:
                typeof out.result === "string" ? out.result : JSON.stringify(out.result, null, 2),
            },
          ],
        });
      } catch (error) {
        return reply(id, {
          content: [{ type: "text", text: (error as Error).message }],
          isError: true,
        });
      }
    }
    default:
      if (id !== null) fail(id, -32601, `method not found: ${req.method}`);
  }
}
