import type { McpServerSpec } from "./types.js";
export function mcpHeaders(
  server: Extract<McpServerSpec, { url: string }>,
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  assertMcpServer(server);
  const headers: Record<string, string> = { ...server.headers };
  for (const [key, ref] of Object.entries(server.headerEnvRefs ?? {})) {
    const value = env[ref];
    if (!Object.hasOwn(env, ref) || typeof value !== "string" || /[\r\n]/.test(value))
      throw new Error("MCP header environment reference is unavailable");
    headers[key] = value;
  }
  return headers;
}
const capabilityReference =
  /(?:^|[^A-Za-z0-9_])ALIGN_(?:TOKEN|BRIDGE_URL|MCP_LEASE_TOKEN|MCP_LEASE_URL)(?:$|[^A-Za-z0-9_])/i;
export function assertMcpReferences(refs: readonly string[]): void {
  if (refs.some((ref) => capabilityReference.test(ref)))
    throw new Error("Reserved Align MCP capability reference");
}
/** Native records never bypass the reference boundary through provider-specific fields. */
export function assertNativeMcpConfig(value: unknown): void {
  if (typeof value === "string") {
    if (capabilityReference.test(value)) throw new Error("Reserved Align MCP capability reference");
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertNativeMcpConfig(item);
    return;
  }
  if (value && typeof value === "object")
    for (const [key, item] of Object.entries(value)) {
      assertMcpReferences([key]);
      assertNativeMcpConfig(item);
    }
}
export function assertMcpServer(server: McpServerSpec): void {
  assertMcpReferences(
    "command" in server ? (server.envRefs ?? []) : Object.values(server.headerEnvRefs ?? {}),
  );
  if (server.nativeConfig) assertNativeMcpConfig(server.nativeConfig);
}
