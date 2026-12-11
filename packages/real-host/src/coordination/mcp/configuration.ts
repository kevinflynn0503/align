// Composition reference: Multica 00e24a8 server/internal/handler/workspace_mcp.go; Align owns the resolver and persistence.
import {
  agentMcpConfig,
  type Agent,
  type AgentMcpView,
  type AgentMcpConfig,
  type McpInventoryEntry,
  type McpSource,
  runtimeIdOf,
} from "@align/contracts";
import { keyOfRuntime } from "../../runtime/catalog.js";
import { envFor } from "../../runtime/env-overrides.js";
import type { McpServerSpec } from "../../runtime/types.js";
import { McpRegistry, mcpLaunchSpec, mcpRevision } from "./registry.js";
import { type InventorySource, nativeMcp } from "./native.js";

export async function validateAgentMcp(root: string, value: unknown): Promise<AgentMcpConfig> {
  const config = agentMcpConfig(value),
    library = await new McpRegistry(root).list();
  if (config.bindings.some((binding) => !library.some((server) => server.id === binding.serverId)))
    throw new Error("Selected MCP server is missing");
  return config;
}
export function mcpEnvironment(agent: Agent): Readonly<Record<string, string | undefined>> {
  return { ...process.env, ...envFor(keyOfRuntime(runtimeIdOf(agent))) };
}

/**
 * The one effective-set owner used both by UI readback and session launch.
 * The CLI's own servers come from Multica's daemon, which also merges them
 * under the Agent's servers at launch; Align launches only its own and the
 * Agent's, and cannot exclude a CLI's own server without editing its global
 * configuration.
 */
export async function resolveAgentMcp(
  root: string,
  agent: Agent,
  native: InventorySource,
  launch: boolean | "probe" = false,
  targetName?: string,
  environment?: Readonly<Record<string, string | undefined>>,
): Promise<{
  view: AgentMcpView;
  servers: readonly McpServerSpec[];
  daemonManagedNative: readonly string[];
}> {
  const config = agentMcpConfig(agent.mcp),
    library = await new McpRegistry(root).list();
  const runtimeId = runtimeIdOf(agent);
  const env = environment ?? mcpEnvironment(agent);
  const inherited = await nativeMcp(native, keyOfRuntime(runtimeId));
  const capabilities = {
    stdio: true,
    http: ["claude", "codex"].includes(runtimeId)
      ? ("supported" as const)
      : ("negotiated" as const),
    nativeExclusion: false,
  };
  if (launch === true && (!config.native.inherit || config.native.excluded.length))
    throw new Error(
      "This runtime cannot exclude inherited MCP servers without changing its global configuration",
    );
  if (
    launch &&
    config.managed.some(
      (server) =>
        !server.enabled &&
        inherited.entries.some((entry) => entry.name === server.name && entry.enabled),
    )
  )
    throw new Error("This runtime cannot suppress a same-named inherited MCP server");
  const inventory: McpInventoryEntry[] = [];
  const effective = new Map<string, { source: McpSource; get?: () => Promise<McpServerSpec> }>();
  const overlay = (
    entry: McpInventoryEntry,
    get?: () => Promise<McpServerSpec>,
    tombstone = false,
    daemonManaged = false,
  ) => {
    if (get || tombstone || daemonManaged) {
      for (let i = 0; i < inventory.length; i++)
        if (inventory[i]!.name === entry.name && inventory[i]!.effective)
          inventory[i] = {
            ...inventory[i]!,
            effective: false,
            reason: "overridden",
            overriddenBy: entry.source,
          };
      effective.delete(entry.name);
      if (get || daemonManaged)
        effective.set(entry.name, { source: entry.source, ...(get ? { get } : {}) });
    }
    inventory.push(entry);
  };
  for (const item of inherited.entries) {
    const excluded = !config.native.inherit || config.native.excluded.includes(item.name);
    const selected = item.enabled && !excluded;
    overlay(
      {
        id: item.id,
        name: item.name,
        source: "native",
        sourceLabel: item.sourceLabel,
        transport: item.transport,
        enabled: item.enabled,
        effective: selected,
        ...(excluded
          ? { reason: "excluded" as const }
          : !item.enabled
            ? { reason: "disabled" as const }
            : {}),
      },
      undefined,
      false,
      selected,
    );
  }
  for (const server of library) {
    const binding = config.bindings.find((b) => b.serverId === server.id),
      selected = Boolean(binding?.enabled && server.enabled);
    overlay(
      {
        id: server.id,
        name: server.name,
        source: "workspace",
        sourceLabel: "workspace",
        transport: server.definition.transport,
        enabled: Boolean(binding?.enabled),
        effective: selected,
        ...(!binding
          ? { reason: "unbound" as const }
          : !selected
            ? { reason: "disabled" as const }
            : {}),
      },
      selected ? () => mcpLaunchSpec(server, root, env) : undefined,
    );
  }
  for (const binding of config.bindings)
    if (!library.some((server) => server.id === binding.serverId)) {
      inventory.push({
        id: binding.serverId,
        name: binding.serverId,
        source: "workspace",
        sourceLabel: "workspace",
        transport: "unknown",
        enabled: binding.enabled,
        effective: false,
        reason: "missing",
      });
      if (launch && binding.enabled) throw new Error("Selected MCP server is missing");
    }
  for (const server of config.managed)
    overlay(
      {
        id: server.id,
        name: server.name,
        source: "agent",
        sourceLabel: "agent",
        transport: server.definition.transport,
        enabled: server.enabled,
        effective: server.enabled,
        ...(!server.enabled ? { reason: "disabled" as const } : {}),
      },
      server.enabled ? () => mcpLaunchSpec(server, root, env) : undefined,
      !server.enabled,
    );
  overlay(
    {
      id: "align",
      name: "align",
      source: "align",
      sourceLabel: "align",
      transport: "stdio",
      enabled: true,
      effective: true,
    },
    undefined,
    true,
  );
  const daemonManagedNative = [...effective.entries()]
    .filter(([, entry]) => entry.source === "native" && !entry.get)
    .map(([name]) => name);
  const view: AgentMcpView = {
    agentId: agent.id,
    repoRoot: root,
    revision: mcpRevision([config, library, inherited.digest, runtimeId]),
    config,
    inventory,
    nativeScope: inherited.scope,
    warnings: [...inherited.warnings],
    capabilities,
  };
  if (!launch) return { view, servers: [], daemonManagedNative };
  const servers: McpServerSpec[] = [];
  for (const [name, entry] of effective)
    if (entry.get && (targetName === undefined || name === targetName))
      servers.push(await entry.get());
  return { view, servers, daemonManagedNative };
}
