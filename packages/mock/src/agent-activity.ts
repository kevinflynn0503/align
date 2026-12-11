import {
  computeAgentActivityHistory,
  computeAgentActivitySnapshot,
  type AgentActivityQuery,
  type AgentActivityHistoryQuery,
} from "@align/contracts";
import type { MockState } from "./state.js";

const facts = (state: MockState) => ({
  agents: [...state.agents.values()],
  tasks: [...state.tasks.values()],
  runs: [...state.runs.values()],
});
export function mockAgentActivitySnapshot(
  state: MockState,
  query: AgentActivityQuery,
  repoRoot: string,
  now = new Date().toISOString(),
) {
  return computeAgentActivitySnapshot(facts(state), query, { repoRoot, now });
}
export function mockAgentActivityHistory(
  state: MockState,
  query: AgentActivityHistoryQuery,
  repoRoot: string,
  now = new Date().toISOString(),
) {
  return computeAgentActivityHistory(facts(state), query, { repoRoot, now });
}
