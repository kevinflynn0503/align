import {
  computeAgentActivityHistory,
  computeAgentActivitySnapshot,
  type Agent,
  type Task,
  type Run,
  type AgentActivityQuery,
  type AgentActivityHistoryQuery,
  type AgentActivitySnapshot,
  type AgentActivityHistoryPage,
} from "@align/contracts";

export interface AgentActivityDeps {
  readonly repoRoot: string;
  readonly agents: () => readonly Agent[] | Promise<readonly Agent[]>;
  readonly tasks: () => readonly Task[] | Promise<readonly Task[]>;
  readonly runs: () => readonly Run[] | Promise<readonly Run[]>;
  readonly now?: () => string;
}

/** Reads the existing project records; project identity is checked by the Host shell. */
export class AgentActivityCore {
  constructor(private readonly deps: AgentActivityDeps) {}
  private async facts() {
    const [agents, tasks, runs] = await Promise.all([
      this.deps.agents(),
      this.deps.tasks(),
      this.deps.runs(),
    ]);
    return { agents, tasks, runs };
  }
  async snapshot(query: AgentActivityQuery): Promise<AgentActivitySnapshot> {
    const now = this.deps.now?.() ?? new Date().toISOString();
    const facts = await this.facts();
    return computeAgentActivitySnapshot(facts, query, {
      repoRoot: this.deps.repoRoot,
      now,
    });
  }
  async history(query: AgentActivityHistoryQuery): Promise<AgentActivityHistoryPage> {
    const now = this.deps.now?.() ?? new Date().toISOString();
    const facts = await this.facts();
    return computeAgentActivityHistory(facts, query, {
      repoRoot: this.deps.repoRoot,
      now,
    });
  }
}
