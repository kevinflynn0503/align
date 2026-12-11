import { describe, expect, it } from "vitest";
import { MockHost } from "./mock.js";

describe("native skills and MCP", () => {
  it("imports a discovered runtime Skill and checks a workspace MCP server", async () => {
    const host = new MockHost({ tickMs: 0 });
    const root = (await host.project())!.repoRoot;
    const found = await host.runtimeSkills!({ runtimeId: "claude", expectedRepoRoot: root });
    expect(found.items.length).toBeGreaterThan(1);
    const added = await host.addSkill!({
      kind: "runtime",
      runtimeId: "claude",
      inventoryId: found.inventoryId,
      itemId: found.items[0]!.id,
      expectedRepoRoot: root,
    });
    expect(added.item.name).toBe(found.items[0]!.name);

    const [server] = await host.mcpServers!();
    const check = await host.checkMcpServer!(
      { source: "workspace", serverId: server!.id, revision: server!.revision },
      root,
    );
    expect(check.toolCount).toBe(check.tools?.length);
    expect(check.toolCount).toBeGreaterThan(0);
  });

  it("excludes an inherited native MCP server for a runtime that supports it", async () => {
    const host = new MockHost({ tickMs: 0 });
    const root = (await host.project())!.repoRoot;
    const view = await host.agentMcp!("ada", root);
    const native = view.inventory.find((row) => row.source === "native")!;
    const next = await host.setAgentMcp!(
      "ada",
      { ...view.config, native: { inherit: true, excluded: [native.name] } },
      root,
      view.revision,
    );
    expect(next.inventory.find((row) => row.id === native.id)?.effective).toBe(false);
  });
});
