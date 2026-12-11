import {
  legacyMcpId,
  mcpRegistration,
  type McpDefinition,
  type McpServerInput,
  type McpServerRegistration,
} from "@align/contracts";
import { constants, existsSync } from "node:fs";
import { access, stat } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { delimiter, isAbsolute, resolve, join } from "node:path";
import { packagedResourcePath } from "../resources.js";
import { WorkflowStore } from "../../work/workflow-store.js";
import type { McpServerSpec } from "../../runtime/types.js";
import { nodeCommand } from "../node-runtime.js";

const FILE = "mcp.yaml";
export const mcpRevision = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
/** The sole legacy read boundary. Every write emits only canonical descriptors. */
export function registration(value: unknown): McpServerRegistration {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid MCP descriptor");
  const raw = value as Record<string, unknown>;
  const input =
    raw.definition === undefined
      ? {
          id: legacyMcpId(String(raw.name)),
          name: raw.name,
          enabled: raw.enabled,
          definition: { transport: "stdio", command: raw.command, args: raw.args, env: raw.env },
        }
      : raw;
  if (
    raw.definition === undefined &&
    Object.keys(raw).some((key) => !["name", "enabled", "command", "args", "env"].includes(key))
  )
    throw new Error("Invalid legacy MCP descriptor");
  const parsed = mcpRegistration(input);
  const { revision: _, ...body } = parsed;
  return { ...body, revision: mcpRevision(body) };
}
function entries(document: Record<string, unknown>): McpServerRegistration[] {
  if (document.servers === undefined) return [];
  if (!Array.isArray(document.servers)) throw new Error("Invalid MCP registry");
  const list = document.servers.map(registration);
  if (
    new Set(list.map((s) => s.name)).size !== list.length ||
    new Set(list.map((s) => s.id)).size !== list.length
  )
    throw new Error("Duplicate MCP server");
  return list;
}
export class McpRegistry {
  private readonly store: WorkflowStore;
  constructor(readonly root: string) {
    this.store = new WorkflowStore(root);
  }
  async list(): Promise<McpServerRegistration[]> {
    return entries(await this.store.readDocument(FILE));
  }
  async save(input: McpServerInput): Promise<McpServerRegistration> {
    const server = mcpRegistration(input, randomUUID());
    await this.store.mutateDocument(FILE, (document) => {
      const list = entries(document),
        previous = list.find((row) => row.id === server.id);
      if (input.id && (!previous || !input.revision || previous.revision !== input.revision))
        throw new Error("MCP configuration changed; refresh before saving");
      if (list.some((row) => row.name === server.name && row.id !== server.id))
        throw new Error("Duplicate MCP name");
      const saved = registration(server);
      document.servers = previous
        ? list.map((row) => (row.id === server.id ? saved : row))
        : [...list, saved];
    });
    return (await this.list()).find((row) => row.id === server.id)!;
  }
  async remove(id: string, revision: string): Promise<void> {
    await this.store.mutateDocument(FILE, (document) => {
      const list = entries(document),
        previous = list.find((row) => row.id === id);
      if (!previous || previous.revision !== revision)
        throw new Error("MCP configuration changed; refresh before removing");
      document.servers = list.filter((row) => row.id !== id);
    });
  }
}
export function resolveReferences(
  refs: Readonly<Record<string, string>>,
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [target, source] of Object.entries(refs)) {
    if (
      !Object.hasOwn(env, source) ||
      typeof env[source] !== "string" ||
      /^(ALIGN_TOKEN|ALIGN_BRIDGE_URL|ALIGN_MCP_LEASE_TOKEN|ALIGN_MCP_LEASE_URL)$/i.test(source)
    )
      throw new Error("MCP environment reference is unavailable");
    result[target] = env[source]!;
  }
  return result;
}
export async function validateLaunch(
  definition: Extract<McpDefinition, { transport: "stdio" }>,
  root: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<string> {
  resolveReferences(definition.env, env);
  const candidates =
    isAbsolute(definition.command) || definition.command.includes("/")
      ? [resolve(root, definition.command)]
      : (env.PATH ?? "").split(delimiter).map((dir) => resolve(dir, definition.command));
  for (const path of candidates) {
    try {
      await access(path, constants.X_OK);
      if ((await stat(path)).isFile()) return path;
    } catch {
      /* next PATH entry */
    }
  }
  throw new Error("MCP executable is unavailable");
}
/** Managed STDIO retains the owned launcher. HTTP goes directly to the CLI's native transport. */
export async function mcpLaunchSpec(
  server: McpServerRegistration,
  root: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<McpServerSpec> {
  const definition = server.definition;
  if (definition.transport === "http") {
    resolveReferences(definition.headers, env);
    return {
      transport: "http",
      name: server.name,
      url: definition.url,
      headerEnvRefs: definition.headers,
    };
  }
  const node = nodeCommand();
  return {
    name: server.name,
    command: node.command,
    args: [
      mcpLauncherPath(),
      JSON.stringify({
        ...server,
        definition: { ...definition, command: await validateLaunch(definition, root, env) },
      }),
    ],
    env: node.env,
    envRefs: [...new Set(Object.values(definition.env))],
  };
}
export function mcpLauncherPath(): string {
  const packaged = packagedResourcePath("mcp-launcher.js");
  const paths = packaged
    ? [packaged]
    : [
        join(import.meta.dirname, "mcp-launcher.js"),
        join(import.meta.dirname, "..", "mcp-launcher.js"),
        join(import.meta.dirname, "launcher.js"),
        join(import.meta.dirname, "..", "..", "..", "dist", "coordination", "mcp", "launcher.js"),
      ];
  const found = paths.find((path) => existsSync(path));
  if (!found) throw new Error("MCP launcher is unavailable");
  return found;
}
