// The MCP servers a CLI configures for itself, as Multica's daemon reports them
// (local-skills request, `mcp_servers`). The daemon also merges them under the
// Agent's own servers when it launches a task, so Align never launches them.
import { createHash } from "node:crypto";

import type { InventorySource } from "../../runtime/types.js";

export type { InventorySource };

export interface NativeMcpEntry {
  readonly id: string;
  readonly name: string;
  readonly sourceLabel: string;
  readonly enabled: boolean;
  readonly transport: "stdio" | "http" | "sse" | "unknown";
}

export interface NativeMcpSnapshot {
  readonly entries: readonly NativeMcpEntry[];
  readonly digest: string;
  readonly scope: "complete" | "partial" | "unsupported";
  readonly warnings: readonly string[];
}

export async function nativeMcp(
  source: InventorySource,
  provider: string,
): Promise<NativeMcpSnapshot> {
  const inventory = await source.inventory(provider).catch(() => null);
  if (!inventory)
    return { entries: [], digest: "unreadable", scope: "partial", warnings: ["unreadable-source"] };
  const entries: NativeMcpEntry[] = [];
  for (const server of inventory.mcpServers) {
    const name = server.name.trim();
    if (!name) continue;
    entries.push({
      id: `native:${name}`,
      name,
      sourceLabel: server.source?.trim() || "user",
      enabled: server.enabled,
      transport:
        server.transport === "stdio" || server.transport === "http" || server.transport === "sse"
          ? server.transport
          : "unknown",
    });
  }
  return {
    entries,
    digest: createHash("sha256").update(JSON.stringify(entries)).digest("hex"),
    scope: inventory.mcpSupported ? "complete" : "unsupported",
    warnings: [],
  };
}
