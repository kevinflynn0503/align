/** Persisted values are environment variable NAMES, never resolved credentials. */
export type McpDefinition =
  | {
      readonly transport: "stdio";
      readonly command: string;
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string>>;
    }
  | {
      readonly transport: "http";
      readonly url: string;
      readonly headers: Readonly<Record<string, string>>;
    };
export interface McpServerInput {
  readonly id?: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly definition: McpDefinition;
  readonly revision?: string;
}
export interface McpServerRegistration extends McpServerInput {
  readonly id: string;
  readonly revision: string;
}
export interface AgentMcpConfig {
  readonly bindings: readonly { readonly serverId: string; readonly enabled: boolean }[];
  readonly managed: readonly McpServerRegistration[];
  readonly native: { readonly inherit: boolean; readonly excluded: readonly string[] };
}
export type McpSource = "workspace" | "agent" | "native" | "align";
export interface RuntimeMcpInput {
  readonly runtimeId: string;
  readonly expectedRepoRoot: string;
}
/** Discovery exposes identity and source only, never command arguments or credentials. */
export interface RuntimeMcpDiscovery {
  readonly runtimeId: string;
  readonly capturedAt: string;
  readonly scope: "complete" | "partial" | "unsupported";
  readonly warnings: readonly string[];
  readonly items: readonly {
    readonly id: string;
    readonly name: string;
    readonly sourceLabel: string;
    readonly transport: "stdio" | "http" | "sse" | "unknown";
    readonly enabled: boolean;
  }[];
}
export interface McpInventoryEntry {
  readonly id: string;
  readonly name: string;
  readonly source: McpSource;
  readonly sourceLabel: string;
  readonly transport: "stdio" | "http" | "sse" | "unknown";
  readonly enabled: boolean;
  readonly effective: boolean;
  readonly reason?:
    "disabled" | "unbound" | "overridden" | "excluded" | "unsupported-transport" | "missing";
  readonly overriddenBy?: McpSource;
}
export interface AgentMcpView {
  readonly agentId: string;
  readonly repoRoot: string;
  readonly revision: string;
  readonly config: AgentMcpConfig;
  readonly inventory: readonly McpInventoryEntry[];
  readonly nativeScope: "complete" | "partial" | "unsupported";
  readonly warnings: readonly string[];
  readonly capabilities: {
    readonly stdio: boolean;
    readonly http: "supported" | "negotiated" | "unsupported";
    readonly nativeExclusion: boolean;
  };
}
export type McpTarget =
  | { readonly source: "workspace"; readonly serverId: string; readonly revision: string }
  | {
      readonly source: "effective";
      readonly agentId: string;
      readonly name: string;
      readonly revision: string;
    };
export interface McpToolSummary {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly schemaDigest: string;
}
export interface McpCheckResult {
  readonly name: string;
  readonly status: "ready" | "error" | "unsupported";
  readonly checkedAt: string;
  readonly toolCount?: number;
  readonly tools?: readonly McpToolSummary[];
  readonly error?: "configuration" | "timeout" | "protocol" | "auth" | "unsupported-transport";
}
export const emptyAgentMcp = (): AgentMcpConfig => ({
  bindings: [],
  managed: [],
  native: { inherit: true, excluded: [] },
});
export const legacyMcpId = (name: string): string => `legacy:${name}`;
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const variable = /^[A-Za-z_][A-Za-z0-9_]*$/;
export function mcpName(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value) ||
    value.toLowerCase() === "align"
  )
    throw new Error("Invalid or reserved MCP name");
  return value;
}
function references(value: unknown, headers = false): Record<string, string> {
  if (!record(value)) throw new Error("MCP references must be an object");
  const result: Record<string, string> = {};
  for (const [target, source] of Object.entries(value)) {
    if (
      !(headers ? /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/ : variable).test(target) ||
      typeof source !== "string" ||
      !variable.test(source) ||
      /^(ALIGN_TOKEN|ALIGN_BRIDGE_URL|ALIGN_MCP_LEASE_TOKEN|ALIGN_MCP_LEASE_URL)$/i.test(source)
    )
      throw new Error("MCP credentials must reference environment variable names");
    if (headers && Object.keys(result).some((key) => key.toLowerCase() === target.toLowerCase()))
      throw new Error("Duplicate MCP header");
    result[target] = source;
  }
  return result;
}
export function mcpDefinition(value: unknown): McpDefinition {
  if (!record(value)) throw new Error("Invalid MCP definition");
  if (value.transport === "stdio") {
    if (
      Object.keys(value).some((key) => !["transport", "command", "args", "env"].includes(key)) ||
      typeof value.command !== "string" ||
      !value.command.trim() ||
      /[\r\n\0]/.test(value.command) ||
      !Array.isArray(value.args) ||
      value.args.some((arg) => typeof arg !== "string" || arg.includes("\0"))
    )
      throw new Error("Invalid MCP command or arguments");
    return {
      transport: "stdio",
      command: value.command,
      args: [...value.args],
      env: references(value.env),
    };
  }
  if (value.transport === "http") {
    if (
      Object.keys(value).some((key) => !["transport", "url", "headers"].includes(key)) ||
      typeof value.url !== "string"
    )
      throw new Error("Invalid MCP HTTP definition");
    const url = new URL(value.url);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
      throw new Error("MCP requires HTTPS or loopback HTTP without embedded credentials");
    return { transport: "http", url: url.toString(), headers: references(value.headers, true) };
  }
  throw new Error("Unsupported MCP transport");
}
export function mcpRegistration(value: unknown, id?: string): McpServerRegistration {
  if (
    !record(value) ||
    typeof value.enabled !== "boolean" ||
    Object.keys(value).some(
      (key) => !["id", "name", "enabled", "definition", "revision"].includes(key),
    )
  )
    throw new Error("Invalid MCP descriptor");
  const name = mcpName(value.name),
    identity = value.id ?? id;
  if (typeof identity !== "string" || !/^[A-Za-z0-9:_-]{1,128}$/.test(identity))
    throw new Error("Invalid MCP id");
  return {
    id: identity,
    name,
    enabled: value.enabled,
    definition: mcpDefinition(value.definition),
    revision: typeof value.revision === "string" ? value.revision : "",
  };
}
export function agentMcpConfig(value: unknown, legacy?: readonly string[]): AgentMcpConfig {
  if (value === undefined)
    return {
      ...emptyAgentMcp(),
      bindings: (legacy ?? []).map((name) => ({ serverId: legacyMcpId(name), enabled: true })),
    };
  if (legacy !== undefined) throw new Error("Conflicting old and current MCP selections");
  if (
    !record(value) ||
    Object.keys(value).some((key) => !["bindings", "managed", "native"].includes(key)) ||
    !Array.isArray(value.bindings) ||
    !Array.isArray(value.managed) ||
    !record(value.native) ||
    typeof value.native.inherit !== "boolean" ||
    !Array.isArray(value.native.excluded) ||
    value.native.excluded.some((name) => typeof name !== "string" || !name.trim()) ||
    Object.keys(value.native).some((key) => !["inherit", "excluded"].includes(key))
  )
    throw new Error("Invalid Agent MCP configuration");
  const bindings = value.bindings.map((binding) => {
    if (
      !record(binding) ||
      typeof binding.serverId !== "string" ||
      !/^[A-Za-z0-9:_-]{1,128}$/.test(binding.serverId) ||
      typeof binding.enabled !== "boolean" ||
      Object.keys(binding).some((key) => !["serverId", "enabled"].includes(key))
    )
      throw new Error("Invalid MCP binding");
    return { serverId: binding.serverId, enabled: binding.enabled };
  });
  const managed = value.managed.map((server) => mcpRegistration(server));
  if (
    new Set(bindings.map((b) => b.serverId)).size !== bindings.length ||
    new Set(managed.map((s) => s.name)).size !== managed.length ||
    new Set(managed.map((s) => s.id)).size !== managed.length
  )
    throw new Error("Duplicate MCP selection");
  return {
    bindings,
    managed,
    native: {
      inherit: value.native.inherit,
      excluded: [...new Set(value.native.excluded as string[])],
    },
  };
}
