import type { ActionCtx, Actions } from "../types.js";
/** Every request is fenced to its initiating project and immutable descriptor/view revision. */
export function mcpActions({
  host,
  data,
}: ActionCtx): Pick<
  Actions,
  | "runtimeMcp"
  | "mcpServers"
  | "saveMcpServer"
  | "removeMcpServer"
  | "checkMcpServer"
  | "agentMcp"
  | "setAgentMcp"
> {
  const root = data.project?.repoRoot;
  const assertProject = async () => {
    if (!root || (await host.project())?.repoRoot !== root) throw new Error("MCP project changed");
    return root;
  };
  const read = async () => {
    await assertProject();
    const rows = await host.mcpServers();
    await assertProject();
    return rows;
  };
  const agentMcp = async (agentId: string) => {
    const result = await host.agentMcp(agentId, await assertProject());
    await assertProject();
    return result;
  };
  return {
    runtimeMcp: async (runtimeId) => {
      const result = await host.runtimeMcp({ runtimeId, expectedRepoRoot: await assertProject() });
      await assertProject();
      return result;
    },
    mcpServers: read,
    agentMcp,
    saveMcpServer: async (input) => {
      await host.saveMcpServer(input, await assertProject());
      return read();
    },
    removeMcpServer: async (id, revision) => {
      await host.removeMcpServer(id, await assertProject(), revision);
      return read();
    },
    checkMcpServer: async (target) => {
      const result = await host.checkMcpServer(target, await assertProject());
      await assertProject();
      return result;
    },
    setAgentMcp: async (id, config, revision) => {
      await host.setAgentMcp(id, config, await assertProject(), revision);
      return agentMcp(id);
    },
  };
}
