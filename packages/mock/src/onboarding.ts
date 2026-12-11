import type {
  BootstrapOnboardingInput,
  OnboardingBootstrapIntent,
  ImportOnboardingInput,
  ImportOnboardingResult,
  OnboardingState,
  OnboardingView,
  SaveOnboardingInput,
  Run,
  TreeProposal,
} from "@align/contracts";
import { createOnboardingState, onboardingBootstrapIntent } from "@align/contracts";
import type { MockState } from "./state.js";

/** Project-scoped in-memory Host adapter. Mock responses never become native CLI evidence. */
export class MockOnboarding {
  readonly #states = new Map<string, OnboardingState>();
  #queue: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly deps: {
      state: MockState;
      beginRun(input: {
        intent: OnboardingBootstrapIntent;
        runId: string;
        agentId: string;
        brief: string;
        options: BootstrapOnboardingInput["options"];
      }): Run;
    },
  ) {}
  #root(root: string) {
    if (root !== this.deps.state.project?.repoRoot) throw new Error("Project changed");
  }
  #empty(root: string): OnboardingState {
    return createOnboardingState(root, new Date().toISOString());
  }
  async read(root: string): Promise<OnboardingView> {
    this.#root(root);
    const state = this.#states.get(root) ?? null;
    return structuredClone({ state, revision: state ? `mock:${state.revision}` : null });
  }
  #put(root: string, state: OnboardingState): OnboardingView {
    this.#root(root);
    const next = { ...state, revision: state.revision + 1, updatedAt: new Date().toISOString() };
    this.#states.set(root, structuredClone(next));
    return structuredClone({ state: next, revision: `mock:${next.revision}` });
  }
  #serial<T>(action: () => Promise<T>): Promise<T> {
    const next = this.#queue.catch(() => {}).then(action);
    this.#queue = next;
    return next;
  }
  save(input: SaveOnboardingInput, root: string): Promise<OnboardingView> {
    return this.#serial(async () => {
      const current = await this.read(root);
      if (input.expectedRevision !== current.revision) throw new Error("ONBOARDING_CONFLICT");
      if (input.draft?.coordinatorAgentId) {
        const agent = this.deps.state.agents.get(input.draft.coordinatorAgentId);
        if (!agent || agent.archived || agent.role !== "coordinator")
          throw new Error("Coordinator is unavailable");
        this.deps.state.project = { ...this.deps.state.project!, coordinatorId: agent.id };
      }
      const state = current.state ?? this.#empty(root);
      return this.#put(root, {
        ...state,
        draft: { ...state.draft, ...input.draft },
        flow: { ...state.flow, ...input.flow },
      });
    });
  }
  importLegacy(input: ImportOnboardingInput, root: string): Promise<ImportOnboardingResult> {
    return this.#serial(async () => {
      const view = await this.read(root);
      if (input.sourceRepoRoot !== root)
        throw new Error("Legacy onboarding belongs to another project");
      if (view.state) return { view, imported: false };
      const state = this.#empty(root);
      const { skipped, ...draft } = input.legacy;
      return {
        imported: true,
        view: this.#put(root, {
          ...state,
          draft: {
            ...state.draft,
            ...draft,
            runtimeSkipped: skipped,
            step: draft.intro
              ? "welcome"
              : draft.goal === null
                ? "goal"
                : draft.template === null
                  ? "template"
                  : "runtime",
          },
          flow: state.flow,
        }),
      };
    });
  }
  bootstrap(input: BootstrapOnboardingInput, root: string): Promise<OnboardingView> {
    return this.#serial(async () => {
      const current = await this.read(root);
      let state = current.state ?? this.#empty(root);
      const intent = onboardingBootstrapIntent(input.intent);
      const existing = state.requests.find((request) => request.requestId === input.requestId);
      if (existing) {
        if (
          onboardingBootstrapIntent(existing.intent) !== intent ||
          existing.agentId !== input.agentId ||
          existing.brief !== input.brief ||
          existing.options.model !== input.options?.model ||
          existing.options.effort !== input.options?.effort ||
          JSON.stringify(existing.options.inherit) !== JSON.stringify(input.options?.inherit)
        )
          throw new Error("ONBOARDING_REQUEST_CONFLICT");
        return current;
      }
      if (input.expectedRevision !== current.revision) throw new Error("ONBOARDING_CONFLICT");
      const agent = this.deps.state.agents.get(input.agentId);
      if (!agent || agent.archived || agent.role !== "coordinator")
        throw new Error("Coordinator is unavailable");
      const runId = crypto.randomUUID();
      const allocatedAt = new Date().toISOString();
      const request = {
        intent,
        requestId: input.requestId,
        runId,
        agentId: agent.id,
        brief: input.brief,
        options: input.options ?? {},
        allocatedAt,
        startedAt: null,
        phase: "allocated" as const,
        launchError: null,
        execution: null,
      };
      state = this.#put(root, {
        ...state,
        requests: [...state.requests, request],
        draft: {
          ...state.draft,
          coordinatorAgentId: agent.id,
          briefText: input.brief,
          step: "brief",
        },
      }).state!;
      if (this.deps.state.project)
        this.deps.state.project = { ...this.deps.state.project, coordinatorId: agent.id };
      try {
        const run = this.deps.beginRun({
          intent,
          runId,
          agentId: agent.id,
          brief: input.brief,
          options: input.options,
        });
        return this.#put(root, {
          ...state,
          requests: state.requests.map((item) =>
            item.runId === runId ? { ...item, startedAt: run.startedAt, phase: "started" } : item,
          ),
        });
      } catch (error) {
        return this.#put(root, {
          ...state,
          requests: state.requests.map((item) =>
            item.runId === runId
              ? {
                  ...item,
                  phase: "launch_failed",
                  launchError: error instanceof Error ? error.message : String(error),
                }
              : item,
          ),
        });
      }
    }).then(() => this.refresh(root));
  }
  refresh(root: string): Promise<OnboardingView> {
    return this.#serial(async () => {
      const current = await this.read(root);
      if (!current.state) return current;
      const state = current.state;
      const requests = state.requests.map((request) => {
        const run = this.deps.state.runs.get(request.runId);
        if (!run || ["running", "waiting_human", "queued"].includes(run.outcome)) return request;
        if (request.execution?.outcome === run.outcome && request.execution.endedAt === run.endedAt)
          return request;
        const messages = this.deps.state.events.get(run.id) ?? [];
        const response = messages
          .filter((event) => event.kind === "message" && event.role === "agent")
          .at(-1);
        return {
          ...request,
          phase: "terminal" as const,
          execution: {
            runId: run.id,
            agentId: run.agentId,
            source: "mock" as const,
            outcome: run.outcome,
            startedAt: run.startedAt,
            endedAt: run.endedAt,
            nativeSessionId: null,
            responseText: response?.kind === "message" ? response.text : (run.summary ?? ""),
            observedAt: new Date().toISOString(),
          },
        };
      });
      const proposal = [...this.deps.state.inbox.values()].find(
        (item) =>
          item.kind === "proposal" && requests.some((request) => request.runId === item.runId),
      );
      const firstProposalDraft =
        state.firstProposalDraft ??
        (proposal?.kind === "proposal" && proposal.runId
          ? {
              runId: proposal.runId,
              source: "mock" as const,
              inboxItemId: proposal.id,
              createdAt: proposal.createdAt,
              areaIds: proposal.proposal.areas.map((area) => area.id),
              taskIds: proposal.proposal.tasks.map((task) => task.id),
              observedAt: new Date().toISOString(),
            }
          : null);
      if (
        requests.every((request, index) => request === state.requests[index]) &&
        firstProposalDraft === state.firstProposalDraft
      )
        return current;
      return this.#put(root, { ...state, requests, firstProposalDraft });
    });
  }
  async accepted(
    root: string,
    item: { id: string; runId: string | null },
    proposal: TreeProposal,
  ): Promise<void> {
    await this.#serial(async () => {
      const state = (await this.read(root)).state;
      if (
        !state ||
        state.firstAcceptedWork ||
        !state.requests.some((request) => request.runId === item.runId)
      )
        return;
      const areas = proposal.areas.flatMap(({ id }) => {
        const area = this.deps.state.areas.get(id);
        return area ? [{ id, title: area.title }] : [];
      });
      const tasks = proposal.tasks.flatMap(({ id }) => {
        const task = this.deps.state.tasks.get(id);
        return task ? [{ id, title: task.title, status: task.status }] : [];
      });
      if (!areas.length && !tasks.length) return;
      this.#put(root, {
        ...state,
        firstAcceptedWork: {
          runId: item.runId!,
          source: "mock",
          inboxItemId: item.id,
          acceptedAt: new Date().toISOString(),
          observedAt: new Date().toISOString(),
          areas,
          tasks,
        },
      });
    });
  }
}
