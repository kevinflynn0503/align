import type { RuntimeMcpDiscovery, RuntimeMcpInput } from "@align/contracts";

import { keyOfRuntime } from "../../runtime/catalog.js";
import { type InventorySource, nativeMcp } from "./native.js";

/** The CLI's own MCP servers as Multica's daemon finds them; nothing is imported or started. */
export async function discoverRuntimeMcp(
  root: string,
  input: RuntimeMcpInput,
  source: InventorySource,
): Promise<RuntimeMcpDiscovery> {
  if (root !== input.expectedRepoRoot) throw new Error("Project changed");
  const snapshot = await nativeMcp(source, keyOfRuntime(input.runtimeId));
  return {
    runtimeId: input.runtimeId,
    capturedAt: new Date().toISOString(),
    scope: snapshot.scope,
    warnings: snapshot.warnings,
    items: snapshot.entries.map(({ id, name, sourceLabel, transport, enabled }) => ({
      id,
      name,
      sourceLabel,
      transport,
      enabled,
    })),
  };
}
