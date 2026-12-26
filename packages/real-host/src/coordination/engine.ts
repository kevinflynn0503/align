import type {
  Agent,
  ContentVersion,
  HostText,
  Language,
  OnboardingBootstrapIntent,
  Review,
  Run,
  TimelineEvent,
  SayTarget,
  Task,
  TurnAttachment,
  TurnOptions,
  Workspace,
} from "@align/contracts";
import { commandFamilies, freshPlanning, hostText, resolvePlanning } from "@align/contracts";

import { type EngineDeps, turnSettings } from "./engine/deps.js";
import { readDispatchInput } from "./engine/input.js";
import {
  executableTask,
  recordExecutionInput,
  assertExecutionInput,
  readExecutionInputReceipt,
} from "./engine/eligibility.js";
import { RunQueue } from "./engine/queue.js";
import { proposalItem, type ProposalInput, type ProposalRequest } from "./proposal.js";
import { freshRun, isResumable } from "./engine/recover.js";
import { claimRejection, mergeRun, rejectRun, releaseRejection } from "./engine/review.js";
import { type LiveSession, runDirOf, SessionPool } from "./engine/sessions.js";
import {
  prepareSupervisionDelivery,
  readSupervisionDelivery,
  type SupervisionDelivery,
} from "./engine/supervision-delivery.js";
import { agentSkills } from "./engine/skills.js";
import { recordVerdict, type VerdictInput } from "./engine/verdict.js";
import { receiveBranch, recordBranch, workspaceFor } from "./engine/steps.js";
import { takeTurn, type TurnRequest } from "./engine/turn.js";
import {
  attachmentEvents,
  type SavedAttachment,
  saveTurnAttachments,
} from "./engine/turn-attachments.js";
import { limitsOf, Watchdogs } from "./engine/watchdog.js";
import {
  assertSharedWorkspace,
  changedPaths,
  diffAgainst,
  releaseReview,
} from "../workspace/git.js";
import { assertReviewVersion, verifyCandidate } from "./engine/verification.js";
import {
  expectedReview,
  readMergedCandidate,
  type CheckedCandidateInput,
} from "./engine/checked-candidate.js";
import { preserveCandidateEvidence, readCandidateEvidence } from "./engine/candidate-evidence.js";
import { assemblePrompt } from "./prompt/index.js";
import {
  chatPrompt,
  proposalPrompt,
  onboardingFirstWorkPrompt,
  coordinatorPrompt,
  decisionsPathFor,
  rolePrompt,
  rosterPrompt,
} from "./prompt.js";
import { teamRoster } from "./roster.js";
import { RuntimeInputUnavailable, type TurnResult } from "../runtime/types.js";

export {
  type ContextReader,
  type EngineDeps,
  nodeExecutable,
  turnSettings,
} from "./engine/deps.js";

const now = () => new Date().toISOString();

/** What a `status` event may carry; `interrupted` is written by the store on restart. */
type EndOutcome = Extract<TimelineEvent, { kind: "status" }>["outcome"];

/**
 * Runs the life of a Run: workspace → turn(s) on the Agent's runtime →
 * candidate commit → checks → Review. One live Run per agent, one per task.
 * Which runtime an Agent runs on is `RuntimeRegistry.runtimeFor` (32 §5.2);
 * the Engine only ever calls `AgentSession.prompt`.
 */
export class Engine {
  readonly #live = new Map<string, LiveSession>();
  readonly #queued = new Map<string, string[]>();
  readonly #executions = new Map<string, Promise<void>>();
  readonly #turns = new Map<string, Promise<void>>();
  readonly #cancellations = new Map<string, AbortController>();
  readonly #sessions: SessionPool;
  readonly #watchdogs: Watchdogs;
  readonly #queue: RunQueue;
  readonly #reviewLocks = new Map<string, AbortController>();
  readonly #reviewJobs = new Set<Promise<unknown>>();
  readonly #archiveLeases = new Set<string>();
  readonly #archivedAgents = new Set<string>();
  readonly #pendingAdmissions = new Map<string, number>();
  readonly #controlJobs = new Set<Promise<unknown>>();
  readonly #controlAgents = new Map<string, number>();
  /** What `plan.propose` is checked against, by Run id; the proposal Inbox item a Run last submitted. */
  readonly #proposals = new Map<
    string,
    ProposalRequest & { itemId: string | null; adHoc?: true }
  >();
  #pendingAdmissionCount = 0;
  #admissionSealed = false;
  #archiveRevision = 0;
  #allocation: Promise<unknown> = Promise.resolve();
  #allocating = false;
  #closing = false;
  #cleaning = false;
  #workspaceBusy = (path: string) =>
    this.#cleaning ||
    this.#reviewLocks.has(path) ||
    [...this.deps.store.runs.values()].some(
      (run) => this.isLive(run) && this.deps.store.workspaces.get(run.workspaceId)?.path === path,
    );

  constructor(private readonly deps: EngineDeps) {
    this.#sessions = new SessionPool({
      repoRoot: () => deps.project().repoRoot,
      store: deps.store,
      bridge: deps.bridge,
      runtimes: deps.runtimes,
      shimPath: deps.shimPath,
      binDir: deps.binDir,
    });
    const limits = () => limitsOf(deps.project());
    this.#queue = new RunQueue(() => limits().maxParallelRuns);
    this.#watchdogs = new Watchdogs({
      store: deps.store,
      limits,
      text: () => this.#text,
      onStop: (runId) => this.stop(runId),
      onTimeout: (runId) => this.#timeout(runId),
    });
  }

  get #text(): HostText {
    return hostText(this.deps.project().language);
  }

  isLive(run: Run): boolean {
    return run.outcome === "running" || run.outcome === "waiting_human";
  }

  liveRunsOf(agentId: string): Run[] {
    return [...this.deps.store.runs.values()].filter(
      (r) => r.agentId === agentId && this.isLive(r),
    );
  }

  liveRunOf(agentId: string): Run | undefined {
    return this.liveRunsOf(agentId)[0];
  }

  #hasCapacity(agent: Agent): boolean {
    return this.liveRunsOf(agent.id).length < Math.max(1, agent.maxConcurrent ?? 1);
  }

  /** Includes preparation and cleanup after the last Run status was written. */
  get admissionBusy(): boolean {
    return (
      this.#pendingAdmissionCount > 0 ||
      this.#archiveLeases.size > 0 ||
      this.#executions.size > 0 ||
      this.#turns.size > 0 ||
      this.#live.size > 0 ||
      this.#queued.size > 0 ||
      this.#reviewJobs.size > 0 ||
      this.#controlAgents.size > 0 ||
      this.#cleaning ||
      [...this.deps.store.runs.values()].some((run) => this.isLive(run))
    );
  }

  /** HostCore calls this synchronously only after every project is idle. */
  sealAdmission(): void {
    this.#admissionSealed = true;
  }

  #assertAdmission(agentId?: string, allowArchived = false): void {
    if (this.#closing || this.#admissionSealed) throw new Error("Host is closing");
    if (agentId && this.#archiveLeases.has(agentId)) throw new Error("AGENT_ARCHIVE_IN_PROGRESS");
    if (agentId && !allowArchived && this.#archivedAgents.has(agentId))
      throw new Error("AGENT_ARCHIVED");
  }

  #assertAgentAdmission(agent: Agent): void {
    this.#assertAdmission(agent.id);
    if (agent.archived) throw new Error("AGENT_ARCHIVED");
  }

  /** Seal before the first await; stale Agent objects cannot slip past a completed archive. */
  async withAgentArchive<T>(agentId: string, write: () => Promise<T>): Promise<T> {
    this.#assertAdmission(undefined);
    if (this.#archiveLeases.has(agentId)) throw new Error("AGENT_HAS_LIVE_RUNS");
    this.#archiveLeases.add(agentId);
    try {
      const belongs = (id: string) => this.deps.store.runs.get(id)?.agentId === agentId;
      if (
        this.liveRunOf(agentId) ||
        this.#pendingAdmissions.has(agentId) ||
        this.#controlAgents.has(agentId) ||
        this.#cleaning ||
        [
          ...this.#live.keys(),
          ...this.#executions.keys(),
          ...this.#turns.keys(),
          ...this.#queued.keys(),
        ].some(belongs)
      )
        throw new Error("AGENT_HAS_LIVE_RUNS");
      const value = await write();
      this.#archivedAgents.add(agentId);
      this.#archiveRevision++;
      return value;
    } finally {
      this.#archiveLeases.delete(agentId);
    }
  }

  /** Called only after a non-archived Agent configuration has persisted. */
  noteAgentActivated(agentId: string): void {
    this.#archivedAgents.delete(agentId);
    this.#archiveRevision++;
  }

  /** .work remains authoritative. A read begun before an archive commit must
   * not clear its protection when that old read resolves afterwards. */
  async readAgents(read: () => Promise<readonly Agent[]>): Promise<readonly Agent[]> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const revision = this.#archiveRevision;
      const agents = await read();
      if (revision !== this.#archiveRevision) continue;
      for (const agent of agents) {
        if (agent.archived) this.#archivedAgents.add(agent.id);
        else this.#archivedAgents.delete(agent.id);
      }
      return agents;
    }
    throw new Error("AGENT_CONFIGURATION_CHANGED");
  }

  #assertFree(task: Task, agent: Agent): void {
    this.#assertAgentAdmission(agent);
    if ([...this.deps.store.runs.values()].some((r) => r.taskId === task.id && this.isLive(r)))
      throw new Error(this.#text.errors.taskAlreadyRunning);
  }

  #register(run: Run): void {
    this.#assertAdmission(run.agentId);
    const { store } = this.deps;
    store.runs.set(run.id, run);
    store.events.set(run.id, []);
    store.emit("runs", [run.id]);
  }

  /** A rejected task-state write must not leave a live Run that never launches. */
  async #registerTaskRun(run: Run, taskId: string): Promise<void> {
    this.#register(run);
    try {
      await this.deps.setTaskStatus(taskId, "running");
    } catch (error) {
      this.#finish(run.id, "failed", error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  dispatch(task: Task, agent: Agent, options?: TurnOptions): Promise<Run> {
    return this.#allocate(agent.id, () => this.#dispatch(task, agent, options));
  }
  #allocate<T>(agentId: string | undefined, action: () => Promise<T>): Promise<T> {
    // Count queued allocations before yielding. An archive/shutdown cannot
    // mistake preparation for an idle Agent merely because no Run exists yet.
    try {
      this.#assertAdmission(agentId);
    } catch (error) {
      return Promise.reject(error);
    }
    this.#pendingAdmissionCount++;
    if (agentId)
      this.#pendingAdmissions.set(agentId, (this.#pendingAdmissions.get(agentId) ?? 0) + 1);
    const next = this.#allocation
      .then(async () => {
        this.#assertAdmission(agentId);
        this.#allocating = true;
        try {
          return await action();
        } finally {
          this.#allocating = false;
        }
      })
      .finally(() => {
        this.#pendingAdmissionCount--;
        if (agentId) {
          const left = (this.#pendingAdmissions.get(agentId) ?? 1) - 1;
          if (left) this.#pendingAdmissions.set(agentId, left);
          else this.#pendingAdmissions.delete(agentId);
        }
      });
    this.#allocation = next.catch(() => undefined);
    return next;
  }

  async #dispatch(task: Task, agent: Agent, options?: TurnOptions): Promise<Run> {
    task = await executableTask(this.deps, task.id);
    this.#assertFree(task, agent);
    const workspace = await workspaceFor(this.deps, task, agent);
    if (this.#workspaceBusy(workspace.path))
      throw new Error("工作区已有执行、检查或合并，请稍后重试。");
    const run = {
      ...freshRun(
        {
          taskId: task.id,
          agentId: agent.id,
          workspaceId: workspace.id,
          channelId: task.areaId ?? null,
        },
        agent,
        options,
      ),
    };
    await recordExecutionInput(this.deps, run, task);
    await this.#registerTaskRun(run, task.id);
    this.#launch(run, task, agent, workspace);
    return run;
  }

  /** Planning uses the selected runtime and the same queue, cancellation and permission boundary. */
  proposeTree(
    agent: Agent,
    brief: string,
    options?: TurnOptions,
    chosenRunId?: string,
    intent: OnboardingBootstrapIntent = "project_plan",
  ): Promise<Run> {
    return this.#allocate(agent.id, async () => {
      this.#assertAgentAdmission(agent);
      if (chosenRunId) {
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(chosenRunId)) throw new Error("Invalid reserved Run id");
        const existing = this.deps.store.findPersistedRun(chosenRunId);
        if (existing) {
          const request = this.deps.store
            .history(chosenRunId)
            .find((event) => event.kind === "message" && event.role === "human");
          if (
            existing.agentId !== agent.id ||
            existing.taskId ||
            existing.conversationId ||
            request?.kind !== "message" ||
            request.text !== (brief || this.#text.events.proposalRequest)
          )
            throw new Error("Reserved Run id belongs to another request");
          return existing;
        }
      }
      if (!this.#hasCapacity(agent)) throw new Error(this.#text.errors.agentBusy(agent.name));
      this.deps.runtimes.runtimeFor(agent);
      const run = {
        ...freshRun({ taskId: "", agentId: agent.id, workspaceId: "" }, agent, options),
        ...(chosenRunId ? { id: chosenRunId } : {}),
      };
      this.#register(run);
      this.deps.store.push(run.id, {
        kind: "message",
        at: now(),
        role: "human",
        text: brief || this.#text.events.proposalRequest,
      });
      this.#admit(
        run.id,
        () => {
          this.#watchdogs.startRun(run.id);
          const execution = this.#proposeTree(run, agent, brief, intent, options).catch(
            (error: unknown) => {
              const current = this.deps.store.runs.get(run.id);
              if (current && this.isLive(current))
                this.#finish(
                  run.id,
                  "failed",
                  error instanceof Error ? error.message : String(error),
                );
            },
          );
          this.#executions.set(run.id, execution);
          void execution.then(() => {
            if (this.#executions.get(run.id) === execution) this.#executions.delete(run.id);
          });
        },
        agent,
      );
      return run;
    });
  }

  async #proposeTree(
    run: Run,
    agent: Agent,
    brief: string,
    intent: OnboardingBootstrapIntent,
    options?: TurnOptions,
  ): Promise<void> {
    const owners = await this.deps.areas();
    const project = this.deps.project();
    // The planning preferences shape the prompt (guidance, never a check on the answer), and the person's ticked
    // sources override the project's `planning.inherit.sources` for this one turn.
    const configured = resolvePlanning(
      project,
      options?.inherit ? { sources: options.inherit } : {},
    );
    const fresh = intent !== "first_work" && (await this.deps.repoKind?.()) === "new";
    const planning = fresh ? freshPlanning(configured) : configured;
    const [tasks, agents, inherited] = await Promise.all([
      this.deps.tasks(),
      this.deps.agents(),
      intent === "first_work" ? "" : (this.deps.inheritance?.(planning).catch(() => "") ?? ""),
    ]);
    this.#proposals.set(run.id, {
      intent,
      owners,
      tasks,
      agents,
      itemId: null,
    });
    let result: TurnResult;
    let submitted: string | null = null;
    try {
      result = await this.#turn({
        run,
        agent,
        cwd: this.deps.project().repoRoot,
        prompt:
          intent === "first_work"
            ? onboardingFirstWorkPrompt(this.deps.project(), brief, owners)
            : proposalPrompt(project, brief, planning, inherited, fresh),
        systemPrompt: rolePrompt(agent, this.deps.project().language),
      });
    } finally {
      // Read before the turn's outcome is judged, so a late call cannot slip in after it.
      submitted = this.#proposals.get(run.id)?.itemId ?? null;
      this.#proposals.delete(run.id);
    }
    const current = this.deps.store.runs.get(run.id);
    if (!current || !this.isLive(current)) return;
    if (result.stop !== "end_turn") {
      this.#finish(
        run.id,
        result.stop === "cancelled" ? "stopped" : "failed",
        result.error ?? this.#text.events.cliFailed,
      );
      return;
    }
    if (!submitted || !this.deps.store.inbox.has(submitted)) {
      this.#finish(run.id, "failed", this.#text.events.noProposal);
      return;
    }
    this.#finish(run.id, "done", this.#text.events.proposalInInbox);
  }

  /**
   * `plan.propose` from any live Run: the candidate becomes that Run's one proposal
   * Inbox item (a second call replaces the first) for the person to review. It is
   * checked only for consistency (known ids, no duplicates, no dependency cycle,
   * no archived agent), so the agent can correct it within the same turn.
   */
  async submitProposal(runId: string, input: ProposalInput): Promise<{ inboxItemId: string }> {
    const run = this.deps.store.runs.get(runId);
    if (!run || !this.isLive(run)) throw new Error("Run is not live");
    let request = this.#proposals.get(runId);
    if (!request || request.adHoc) {
      const [owners, tasks, agents] = await Promise.all([
        this.deps.areas(),
        this.deps.tasks(),
        this.deps.agents(),
      ]);
      request = {
        intent: "project_plan",
        owners,
        tasks,
        agents,
        itemId: request?.itemId ?? null,
        adHoc: true,
      };
      this.#proposals.set(runId, request);
    }
    const item = proposalItem(run, input, request, this.#text, this.deps.project().language);
    const replaced = request.itemId;
    if (replaced) this.deps.store.inbox.delete(replaced);
    this.deps.store.inbox.set(item.id, item);
    this.#proposals.set(runId, { ...request, itemId: item.id });
    this.deps.store.emit("inbox", replaced ? [replaced, item.id] : [item.id]);
    return { inboxItemId: item.id };
  }

  /** `review.verdict`: keep a reviewer's judgement on the candidate it judged. */
  recordVerdict(taskId: string, input: VerdictInput): Promise<{ candidateRunId: string }> {
    return recordVerdict(this.deps, taskId, input);
  }

  /** A question gets its own Run/session scope and never changes a work record's progress. */
  startConversation(
    agent: Agent,
    conversationId: string,
    contextSnapshotId: string,
    text: string,
    context: string,
    images: readonly ContentVersion[] = [],
    attachments?: readonly TurnAttachment[],
  ): Run {
    this.#assertAgentAdmission(agent);
    if (!this.#hasCapacity(agent)) throw new Error(this.#text.errors.agentBusy(agent.name));
    if (
      [...this.deps.store.runs.values()].some(
        (r) => r.conversationId === conversationId && this.isLive(r),
      )
    )
      throw new Error("当前问题还在回答中，请结束后继续。");
    const run: Run = {
      ...freshRun({ taskId: "", agentId: agent.id, workspaceId: "" }, agent),
      conversationId,
      contextSnapshotId,
      purpose: "chat",
    };
    this.#register(run);
    this.deps.store.push(run.id, { kind: "message", at: now(), role: "human", text });
    this.#admit(
      run.id,
      () => {
        this.#watchdogs.startRun(run.id);
        // The person's files are stored with the Run and shown right after their message,
        // then travel with the turn as the daemon's own attachments.
        const execution = (async () => {
          const files = await saveTurnAttachments(runDirOf(this.deps.store, run.id), attachments);
          for (const event of attachmentEvents(files)) this.deps.store.push(run.id, event);
          await this.#chatTurn(
            run,
            agent,
            this.deps.project().repoRoot,
            text,
            context,
            images,
            files,
          );
        })().catch((error: unknown) => {
          const current = this.deps.store.runs.get(run.id);
          if (current && this.isLive(current))
            this.#finish(run.id, "failed", error instanceof Error ? error.message : String(error));
        });
        this.#executions.set(run.id, execution);
        void execution.then(() => {
          if (this.#executions.get(run.id) === execution) this.#executions.delete(run.id);
        });
      },
      agent,
    );
    return run;
  }

  /**
   * Continue an `interrupted` Run (32 §11.4): a new Run on the same task,
   * Agent and workspace, hence the same provider session; the old Run keeps
   * saying what happened to it.
   */
  resume(runId: string, tasks: readonly Task[], agents: readonly Agent[]): Promise<Run> {
    return this.#allocate(this.deps.store.runs.get(runId)?.agentId, () =>
      this.#resume(runId, tasks, agents),
    );
  }
  async #resume(runId: string, tasks: readonly Task[], agents: readonly Agent[]): Promise<Run> {
    const run = this.deps.store.runs.get(runId);
    if (!run) throw new Error(this.#text.errors.unknownRun(runId));
    if (!isResumable(run)) throw new Error(this.#text.events.notResumable);
    const agent = agents.find((a) => a.id === run.agentId);
    if (!agent) throw new Error(this.#text.errors.unknownAgent(run.agentId));
    this.#assertAgentAdmission(agent);
    if (!run.taskId) {
      // A chat Run has no task or workspace of its own: it continues in place,
      // on the same provider session, the way a follow-up does.
      const ws = this.deps.store.workspaces.get(run.workspaceId);
      this.#startChatTurn(run, agent, this.#chatCwd(ws), this.#text.events.resumeChatFollowUp);
      return this.deps.store.runs.get(run.id) ?? run;
    }
    // Only the task's last Run carries on; an older one would undo what came after it.
    const later = [...this.deps.store.runs.values()].some(
      (other) => other.taskId === run.taskId && other.startedAt > run.startedAt,
    );
    if (later) throw new Error(this.#text.events.notResumable);
    const task = await executableTask(this.deps, run.taskId);
    this.#assertFree(task, agent);
    const workspace = this.deps.store.workspaces.get(run.workspaceId);
    if (!workspace) throw new Error("原工作区记录已不可用；历史仍保留，请从任务重新派发。");
    if (workspace.kind === "shared")
      await assertSharedWorkspace(this.deps.project().repoRoot, workspace);
    else await releaseReview(workspace.path, workspace.branch);
    if (this.#workspaceBusy(workspace.path))
      throw new Error("工作区已有执行、检查或合并，请稍后重试。");
    const next = {
      ...freshRun(
        {
          taskId: task.id,
          agentId: agent.id,
          workspaceId: workspace.id,
          channelId: task.areaId ?? null,
        },
        { model: run.model, effort: run.effort },
      ),
    };
    await recordExecutionInput(this.deps, next, task);
    await this.#registerTaskRun(next, task.id);
    this.#launch(next, task, agent, workspace, this.#text.events.resumeFollowUp);
    return next;
  }

  /** First turn now, or when a concurrency slot frees up (32 §8.3). */
  #launch(run: Run, task: Task, agent: Agent, workspace: Workspace, followUp?: string): void {
    this.#assertAgentAdmission(agent);
    const cancellation = new AbortController();
    this.#cancellations.set(run.id, cancellation);
    this.#admit(
      run.id,
      () => {
        this.#watchdogs.startRun(run.id);
        const execution = this.#execute(run, task, agent, workspace, followUp, cancellation.signal);
        this.#executions.set(run.id, execution);
        void execution.then(
          () => {
            this.#executions.delete(run.id);
            this.#cancellations.delete(run.id);
          },
          async (error: unknown) => {
            this.#executions.delete(run.id);
            this.#cancellations.delete(run.id);
            const current = this.deps.store.runs.get(run.id);
            if (current && this.isLive(current)) {
              if (run.taskId)
                await this.deps.setTaskStatus(run.taskId, "todo").catch(() => undefined);
              if (!this.isLive(this.deps.store.runs.get(run.id) ?? current)) return;
              this.#finish(
                run.id,
                "failed",
                error instanceof Error ? error.message : String(error),
              );
            }
          },
        );
      },
      agent,
    );
  }

  /**
   * Starts `start` now or parks the Run behind repo + per-profile concurrency limits.
   * A parked Run carries `queued` until its first turn begins, so a reader can
   * tell "waiting for a slot" from "running" without parsing the progress line.
   */
  #admit(runId: string, start: () => void, agent?: Agent): void {
    this.#assertAdmission(this.deps.store.runs.get(runId)?.agentId);
    const { store } = this.deps;
    const profile = agent
      ? { id: agent.id, limit: Math.max(1, agent.maxConcurrent ?? 1) }
      : undefined;
    const ahead = this.#queue.admit(
      runId,
      () => {
        const current = store.runs.get(runId);
        if (this.#closing || this.#admissionSealed || !current || !this.isLive(current)) return;
        if (store.runs.get(runId)?.queued) store.updateRun(runId, { queued: false });
        start();
      },
      profile,
    );
    if (ahead === 0) return;
    store.updateRun(runId, { queued: true });
    store.push(runId, { kind: "progress", at: now(), text: this.#text.events.queued(ahead) });
  }

  async #execute(
    run: Run,
    task: Task,
    agent: Agent,
    workspace: Workspace,
    followUp?: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const { store } = this.deps;
    task = await assertExecutionInput(this.deps, run);
    const root = this.deps.project().repoRoot;
    const worktree = workspace.kind === "worktree";
    // The daemon continues the task's branch in its own worktree; the review
    // checkout lets go of it first.
    if (worktree) await releaseReview(workspace.path, workspace.branch);
    else await assertSharedWorkspace(root, workspace);
    if (!this.isLive(store.runs.get(run.id) ?? run)) return;
    const project = this.deps.project();
    // The input pack of coordination.md §2, read from `.work` through the deps.
    const input = await readDispatchInput(this.deps, task);
    if (!this.isLive(store.runs.get(run.id) ?? run)) return;
    // A registered document may have been renamed or deleted since; the turn
    // goes ahead without it and the Run says so.
    if (input.skipped.length)
      store.push(run.id, {
        kind: "progress",
        at: now(),
        text: this.#text.events.skippedDocs(input.skipped),
      });
    const coordinator = project.coordinatorId === agent.id;
    const adversarialGate = [...input.chain]
      .reverse()
      .find((area) => area.policy?.adversarialGate !== undefined)?.policy?.adversarialGate;
    const gateNotice =
      adversarialGate === true
        ? project.language === "en"
          ? "Channel gate: cross-model adversarial review is enabled. Verify acceptance criteria, boundary invariants, and concrete test evidence before calling task done."
          : "频道门禁：已开启异源模型对抗审查门禁。在声明任务完成前，必须提供可复核的验收核对、边界不变量与真实测试证据。"
        : "";
    // Whichever Run of the task gets a started turn first after a rejection carries its reason, once.
    const rejection = claimRejection(this.deps, task.id, run.id);
    const effectiveInstructions = [agent.instructions.trim(), gateNotice]
      .filter(Boolean)
      .join("\n\n");
    const { systemPrompt, firstMessage } = assemblePrompt({
      lang: project.language,
      runtime: {
        taskId: task.id,
        workspace: worktree ? root : workspace.path,
        commandFamilies: commandFamilies(),
        nodeDecisionsPath: decisionsPathFor(task),
      },
      role: coordinator ? "coordinator" : "worker",
      roster: coordinator ? await this.#rosterText(project.language) : "",
      agentInstructions: effectiveInstructions,
      nodes: input.nodes,
      contextFiles: input.context,
      memories: input.memories,
      task: {
        title: task.title,
        ...(task.goal !== undefined ? { goal: task.goal } : {}),
        acceptance: task.acceptance,
        areaPath: input.chain.map((a) => a.title).join(" / "),
        paths: input.chain.flatMap((a) => a.paths),
        ...input.task,
      },
      followUp: [rejection?.text, followUp].filter(Boolean).join("\n\n") || undefined,
      checks: project.checks,
      setup: worktree ? (project.setup ?? []) : [],
    });
    const result = await this.#turn({
      run,
      agent,
      cwd: worktree ? root : workspace.path,
      ...(worktree ? { isolation: "worktree" as const } : {}),
      prompt: firstMessage,
      systemPrompt,
      task,
      ...(rejection ? { onStarted: rejection.commit } : {}),
    });
    const current = store.runs.get(run.id);
    if (!current || !this.isLive(current)) return;

    if (result.stop === "cancelled") {
      this.#finish(run.id, "stopped", this.#text.events.stoppedByUser);
      await this.deps.setTaskStatus(task.id, "todo");
      return;
    }
    if (result.stop === "error") {
      this.#finish(run.id, "failed", result.error ?? this.#text.events.cliFailed);
      await this.deps.setTaskStatus(task.id, "todo");
      return;
    }
    // Worktree work arrives as a branch; none (yet) means the agent changed nothing.
    const branch = worktree ? (result.branch ?? workspace.branch) : null;
    const queued = [...(this.#queued.get(run.id) ?? []), ...(result.unsent ?? [])];
    if (queued.length) {
      this.#queued.delete(run.id);
      if (branch) workspace = recordBranch(this.deps, workspace, branch);
      return this.#execute(run, task, agent, workspace, queued.join("\n\n"), signal);
    }
    if (branch) workspace = await receiveBranch(this.deps, run.id, workspace, branch, signal);
    if (!this.isLive(store.runs.get(run.id) ?? run)) return;
    const changed =
      !worktree || branch ? await diffAgainst(workspace.path, workspace.baseCommit) : [];
    const uncommitted = worktree
      ? []
      : await changedPaths(workspace.path, (await this.deps.managedPaths?.()) ?? []);
    if (
      !result.finalText &&
      changed.length === 0 &&
      uncommitted.length === 0 &&
      !this.#didAnything(run.id)
    ) {
      this.#finish(run.id, "failed", this.#text.events.emptyTurn);
      await this.deps.setTaskStatus(task.id, "todo");
      return;
    }
    const review = await verifyCandidate(this.deps, run, workspace, signal);
    if (!this.isLive(store.runs.get(run.id) ?? run)) return;
    const filesChanged = review.files;
    store.reviews.set(run.id, review);
    store.updateRun(run.id, { changedFiles: filesChanged.length });
    store.workspaces.set(workspace.id, {
      ...(store.workspaces.get(workspace.id) ?? workspace),
      dirty: filesChanged.length > 0,
    });
    store.emit("workspaces", [workspace.id]);
    store.emit("reviews", [run.id]);
    this.#finish(run.id, "done", result.finalText || this.#text.events.finished);
    await this.deps.setTaskStatus(task.id, "review");
  }

  /**
   * Where a conversation about a task's work runs: its review checkout once a
   * branch was delivered, the repository otherwise.
   */
  #chatCwd(ws: Workspace | undefined): string {
    return ws && (ws.kind === "shared" || ws.branch) ? ws.path : this.deps.project().repoRoot;
  }

  /** Whether the Run's timeline holds anything the Agent did: a word, a tool call, a diff. */
  #didAnything(runId: string, from = 0): boolean {
    return (this.deps.store.events.get(runId) ?? [])
      .slice(from)
      .some(
        (e) =>
          (e.kind === "message" && e.role === "agent" && e.text.trim() !== "") ||
          e.kind === "tool" ||
          e.kind === "diff",
      );
  }

  /** One turn on the Agent's runtime (see `engine/turn.ts`), watched for inactivity. */
  async #turn(request: Omit<TurnRequest, "onActivity" | "skills">): Promise<TurnResult> {
    const runId = request.run.id;
    this.#watchdogs.startTurn(runId);
    let released!: () => void;
    const finished = new Promise<void>((resolve) => {
      released = resolve;
    });
    this.#turns.set(runId, finished);
    let result: TurnResult;
    try {
      const project = this.deps.project();
      const skills = await agentSkills({
        repoRoot: project.repoRoot,
        agent: request.agent,
        coordinator: project.coordinatorId === request.agent.id,
        language: project.language,
        ...(project.skillsDir ? { skillsDir: project.skillsDir } : {}),
        ...(this.deps.skillLibraryDir ? { libraryDir: this.deps.skillLibraryDir } : {}),
      });
      if (this.#closing || !this.isLive(this.deps.store.runs.get(runId) ?? request.run))
        result = { stop: "cancelled", sessionId: null, finalText: "" };
      else
        result = await takeTurn(this.deps, this.#sessions, this.#live, {
          ...request,
          skills,
          onActivity: () => this.#watchdogs.touch(runId),
        });
    } catch (error) {
      result = { stop: "error", sessionId: null, finalText: "", error: String(error) };
    } finally {
      this.#watchdogs.endTurn(runId);
      if (this.#turns.get(runId) === finished) this.#turns.delete(runId);
      released();
    }
    return result;
  }

  /**
   * The lead's live roster (extensions-collaboration.md §6.2), read fresh for
   * each turn from the same derivation `align agent list` uses.
   */
  async #rosterText(language: Language): Promise<string> {
    const [agents, areas, runtimes] = await Promise.all([
      this.deps.agents(),
      this.deps.areas(),
      this.deps.runtimeStatus?.() ?? Promise.resolve([]),
    ]);
    const members = teamRoster({
      agents,
      areas,
      runs: this.deps.store.runs.values(),
      runtimes,
      leadId: this.deps.project().coordinatorId,
    });
    return rosterPrompt(members, language);
  }

  #finish(runId: string, outcome: EndOutcome, summary: string): void {
    const endedAt = now();
    this.#dropQueued(runId);
    const queued = this.deps.store.runs.get(runId)?.queued ? { queued: false } : {};
    this.deps.store.updateRun(runId, {
      outcome,
      endedAt,
      summary: summary || null,
      ...queued,
    });
    this.deps.store.push(runId, {
      kind: "status",
      at: endedAt,
      outcome,
      ...(summary ? { summary } : {}),
    });
    this.deps.store.releaseBoardClaim?.(runId);
    const taskId = this.deps.store.runs.get(runId)?.taskId;
    if (taskId) releaseRejection(this.deps, taskId);
    this.#watchdogs.endRun(runId);
    this.#queue.release(runId);
  }

  /**
   * Follow-ups still waiting for the next turn when a Run ends are not delivered
   * (they were only in memory); the timeline already shows them as sent, so it
   * also says they were not.
   */
  #dropQueued(runId: string): void {
    const texts = this.#queued.get(runId);
    this.#queued.delete(runId);
    if (texts?.length)
      this.deps.store.push(runId, {
        kind: "progress",
        at: now(),
        text: this.#text.events.undelivered(texts),
      });
  }

  #controlJob<T>(runId: string, action: () => Promise<T>): Promise<T> {
    const agentId = this.deps.store.runs.get(runId)?.agentId;
    if (agentId) this.#controlAgents.set(agentId, (this.#controlAgents.get(agentId) ?? 0) + 1);
    const job = Promise.resolve()
      .then(action)
      .finally(() => {
        this.#controlJobs.delete(job);
        if (agentId) {
          const left = (this.#controlAgents.get(agentId) ?? 1) - 1;
          if (left) this.#controlAgents.set(agentId, left);
          else this.#controlAgents.delete(agentId);
        }
      });
    this.#controlJobs.add(job);
    return job;
  }

  /** The Run outlived `runMaxHours` (32 §4.5): cancel it and say why. */
  #timeout(runId: string): Promise<void> {
    return this.#controlJob(runId, () => this.#timeoutRun(runId));
  }
  async #timeoutRun(runId: string): Promise<void> {
    const run = this.deps.store.runs.get(runId);
    if (!run || !this.isLive(run)) return;
    await this.#live.get(runId)?.session.cancel();
    await this.deps.bridge.releaseProcesses(runId);
    this.#dropQueued(runId);
    this.#finish(
      runId,
      "failed",
      this.#text.events.runTimedOut(limitsOf(this.deps.project()).maxHours),
    );
    if (run.taskId) await this.deps.setTaskStatus(run.taskId, "todo");
  }

  /** Ends every live session; the provider handles stay resumable (32 §5.4). */
  async close(): Promise<void> {
    this.#closing = true;
    for (const controller of this.#reviewLocks.values()) controller.abort();
    await this.#allocation;
    await Promise.allSettled(this.#reviewJobs);
    for (const cancellation of this.#cancellations.values()) cancellation.abort();
    this.#cancellations.clear();
    this.#live.clear();
    for (const runId of [...this.#queued.keys()]) this.#dropQueued(runId);
    this.#queue.clear();
    this.#watchdogs.close();
    await this.#sessions.closeAll();
    await Promise.allSettled([
      ...this.#executions.values(),
      ...this.#turns.values(),
      ...this.#controlJobs,
    ]);
  }

  stop(runId: string): Promise<void> {
    return this.#controlJob(runId, () => this.#stop(runId));
  }
  async #stop(runId: string): Promise<void> {
    this.#cancellations.get(runId)?.abort();
    const live = this.#live.get(runId);
    if (live) await live.session.cancel();
    await this.deps.bridge.releaseProcesses(runId);
    this.#dropQueued(runId);
    this.#queue.remove(runId);
    const run = this.deps.store.runs.get(runId);
    if (run && this.isLive(run)) {
      this.#finish(runId, "stopped", this.#text.events.stoppedByUser);
      if (run.taskId) await this.deps.setTaskStatus(run.taskId, "todo");
    }
    await this.#executions.get(runId);
    await this.#turns.get(runId);
  }

  /**
   * Human speaks. Live run: queued for a follow-up turn after this one. Idle
   * agent: a chat Run in the repo root, read-only. `options` are written onto
   * the Run before the turn they apply to starts, which is how `#turn` picks
   * them up; a live Run's current CLI process is unaffected. A `recorded`
   * target already carries the text on its timeline (`align task send` wrote
   * it as the sender's note), so only the delivery happens here (33 §7 E3).
   */
  say(
    target: SayTarget,
    text: string,
    agents: readonly Agent[],
    options?: TurnOptions,
  ): Promise<Run> {
    const agentId =
      "runId" in target ? this.deps.store.runs.get(target.runId)?.agentId : target.agentId;
    return this.#allocate(agentId, () => this.#say(target, text, agents, options));
  }

  async #say(
    target: SayTarget,
    text: string,
    agents: readonly Agent[],
    turnOptions?: TurnOptions,
  ): Promise<Run> {
    const { store, project } = this.deps;
    const { attachments, ...settings } = turnOptions ?? {};
    const options: TurnOptions | undefined =
      turnOptions && Object.keys(settings).length ? settings : undefined;
    /** The files the person attached, copied into the Run's directory. */
    const save = (id: string) => saveTurnAttachments(runDirOf(store, id), attachments);
    /** The person's message, then those files. */
    const push = (id: string, files: readonly SavedAttachment[]) => {
      if (target.recorded) return;
      store.push(id, { kind: "message", at: now(), role: "human", text });
      for (const event of attachmentEvents(files)) store.push(id, event);
    };
    if ("runId" in target) {
      const run = store.runs.get(target.runId);
      if (!run) throw new Error(this.#text.errors.unknownRun(target.runId));
      if (run.taskId) await executableTask(this.deps, run.taskId);
      const agent = agents.find((a) => a.id === run.agentId);
      if (!agent) throw new Error(this.#text.errors.unknownAgent(run.agentId));
      this.#assertAgentAdmission(agent);
      const next = options ? (store.updateRun(run.id, turnSettings(run, options)) ?? run) : run;
      const files = await save(run.id);
      push(run.id, files);
      if (this.isLive(run)) {
        // A live session takes the sentence now (`claude` queues it into the
        // running turn, 32 §5.2); a one-shot CLI has no live channel, so it
        // becomes the follow-up section of the next turn's prompt. Files
        // attached mid-turn reach it as paths it can read.
        const input = files.length
          ? `${text}\n\n${files.map((file) => `- ${file.path}`).join("\n")}`
          : text;
        if (options) this.#queued.set(run.id, [...(this.#queued.get(run.id) ?? []), input]);
        else await this.#deliverInput(next, agent, input);
        return next;
      }
      const ws = store.workspaces.get(run.workspaceId);
      // Finished run: continue the same provider session as a new chat turn in its workspace.
      this.#startChatTurn(next, agent, this.#chatCwd(ws), text, "", [], files);
      return next;
    }
    const task = target.taskId ? await executableTask(this.deps, target.taskId) : undefined;
    const agent = agents.find((a) => a.id === target.agentId);
    if (!agent) throw new Error(this.#text.errors.unknownAgent(target.agentId));
    this.#assertAgentAdmission(agent);
    const liveRuns = this.liveRunsOf(agent.id);
    const live = target.taskId
      ? liveRuns.find((r) => r.taskId === target.taskId)
      : liveRuns.find((r) => !r.taskId);
    if (live?.conversationId) throw new Error(this.#text.errors.agentBusy(agent.name));
    if (live)
      return this.#say(
        { runId: live.id, recorded: target.recorded ?? false },
        text,
        agents,
        turnOptions,
      );
    if (!this.#hasCapacity(agent)) throw new Error(this.#text.errors.agentBusy(agent.name));
    const run = freshRun(
      {
        taskId: target.taskId ?? "",
        agentId: agent.id,
        workspaceId: "",
        channelId: task?.areaId ?? null,
      },
      agent,
      options,
    );
    const files = await save(run.id);
    this.#register(run);
    push(run.id, files);
    this.#startChatTurn(run, agent, project().repoRoot, text, "", [], files);
    return run;
  }

  /**
   * The supervision loop hands the front desk something a child did (36 §7).
   * It is a chat turn on the supervisor's own conversation, but the text is a
   * `system` line — the Host speaking — and the Run is marked so the person's
   * conversation view can fold it.
   */
  readSupervisionDelivery = (deliveryId: string) =>
    readSupervisionDelivery(this.deps.store, deliveryId);

  wakeSupervisor(
    supervisorId: string,
    text: string,
    agents: readonly Agent[],
    delivery?: SupervisionDelivery,
  ): Promise<Run> {
    return this.#allocate(supervisorId, () =>
      this.#wakeSupervisor(supervisorId, text, agents, delivery),
    );
  }

  async #wakeSupervisor(
    supervisorId: string,
    text: string,
    agents: readonly Agent[],
    delivery?: SupervisionDelivery,
  ): Promise<Run> {
    const { store, project } = this.deps;
    const agent = agents.find((a) => a.id === supervisorId);
    if (!agent) throw new Error(this.#text.errors.unknownAgent(supervisorId));
    this.#assertAgentAdmission(agent);
    const planned = delivery
      ? await prepareSupervisionDelivery(store, supervisorId, text, delivery)
      : null;
    const existing = planned ? store.runs.get(planned.runId) : undefined;
    if (existing) return existing;
    if (this.#closing) throw new Error("Host is closing");
    const live = this.liveRunOf(agent.id);
    // A durable delivery waits for its own Run. It cannot be acknowledged as
    // an untracked steer into somebody's existing conversation.
    if (delivery && live) throw new Error(this.#text.errors.agentBusy(agent.name));
    if (live?.conversationId) throw new Error(this.#text.errors.agentBusy(agent.name));
    if (live) {
      store.push(live.id, { kind: "message", at: now(), role: "system", text });
      await this.#deliverInput(live, agent, text);
      return live;
    }
    const run: Run = {
      ...freshRun({ taskId: "", agentId: agent.id, workspaceId: "" }, agent),
      ...(planned ? { id: planned.runId } : {}),
      purpose: "supervision",
    };
    this.#register(run);
    store.push(run.id, { kind: "message", at: now(), role: "system", text });
    this.#startChatTurn(run, agent, project().repoRoot, text);
    return run;
  }

  async #deliverInput(run: Run, agent: Agent, text: string): Promise<void> {
    const live = this.#live.get(run.id);
    if (live && live.kind !== "oneshot") {
      try {
        await live.session.steer(text);
        return;
      } catch (error) {
        if (!(error instanceof RuntimeInputUnavailable)) throw error;
      }
    }
    const current = this.deps.store.runs.get(run.id);
    if (current && this.isLive(current))
      this.#queued.set(run.id, [...(this.#queued.get(run.id) ?? []), text]);
    else if (current)
      this.#startChatTurn(
        current,
        agent,
        this.#chatCwd(this.deps.store.workspaces.get(current.workspaceId)),
        text,
      );
  }

  #startChatTurn(
    run: Run,
    agent: Agent,
    cwd: string,
    text: string,
    context = "",
    images: readonly ContentVersion[] = [],
    files: readonly SavedAttachment[] = [],
  ): void {
    this.#assertAgentAdmission(agent);
    // Every chat turn has the wall clock a dispatched Run has; `endRun` clears it.
    this.#watchdogs.startRun(run.id);
    const execution = this.#chatTurn(run, agent, cwd, text, context, images, files).catch(
      (error: unknown) => {
        const current = this.deps.store.runs.get(run.id);
        if (current && this.isLive(current)) this.#finish(run.id, "failed", String(error));
      },
    );
    this.#executions.set(run.id, execution);
    void execution.finally(() => {
      if (this.#executions.get(run.id) === execution) this.#executions.delete(run.id);
    });
  }

  async #chatTurn(
    run: Run,
    agent: Agent,
    cwd: string,
    text: string,
    context = "",
    images: readonly ContentVersion[] = [],
    files: readonly SavedAttachment[] = [],
  ): Promise<void> {
    this.#assertAgentAdmission(agent);
    const { store, project } = this.deps;
    // Every turn of a chat Run is bracketed by status events, the same contract
    // the mock keeps (32 §10.4): a follow-up reopens the Run with `running`,
    // and each reply closes it with `done` (or `failed`), which is what ends a
    // `runStream` reader.
    const reopened = store.runs.get(run.id)?.outcome !== "running";
    store.updateRun(run.id, { outcome: "running", endedAt: null });
    if (reopened) store.push(run.id, { kind: "status", at: now(), outcome: "running" });
    const language = project().language;
    // The coordinator's screen is this conversation (32 §8.2, §12.1), so its
    // chat turns get the role paragraph that tells it to write the tree.
    const coordinator = !run.conversationId && project().coordinatorId === agent.id;
    const roster = coordinator ? await this.#rosterText(language) : "";
    const beforeEvents = store.events.get(run.id)?.length ?? 0;
    const result = await this.#turn({
      run,
      agent,
      cwd,
      prompt: chatPrompt(agent, text, language, true),
      systemPrompt: [
        rolePrompt(agent, language),
        coordinator ? coordinatorPrompt(language) : "",
        roster,
        context,
      ]
        .filter(Boolean)
        .join("\n\n"),
      images,
      files,
    });
    // Stopped by the person, or marked interrupted by a Host shutdown a moment
    // before the dying child reported back: that verdict stands.
    const current = store.runs.get(run.id);
    if (!current || !this.isLive(current)) return;
    if (result.stop === "cancelled") {
      this.#finish(run.id, "stopped", this.#text.events.stoppedByUser);
      return;
    }
    if (result.stop === "error") {
      // The CLI's own words when it gave any; the Host only says "the CLI failed" otherwise.
      this.#finish(run.id, "failed", result.error ?? this.#text.events.cliFailed);
      return;
    }
    const queued = [...(this.#queued.get(run.id) ?? []), ...(result.unsent ?? [])];
    if (queued.length) {
      this.#queued.delete(run.id);
      return this.#chatTurn(run, agent, cwd, queued.join("\n\n"), context);
    }
    if (!result.finalText && !this.#didAnything(run.id, beforeEvents)) {
      this.#finish(run.id, "failed", this.#text.events.emptyTurn);
      return;
    }
    this.#finish(run.id, "done", result.finalText || "");
  }

  #reviewOperation<T>(
    runId: string,
    merge: boolean,
    action: (run: Run, ws: Workspace, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const run = this.deps.store.runs.get(runId);
    const ws = run && this.deps.store.workspaces.get(run.workspaceId);
    if (!run || !ws || this.#closing || this.#admissionSealed || this.#allocating)
      return Promise.reject(new Error("工作区暂不可用，请稍后重试。"));
    try {
      this.#assertAdmission(run.agentId, true);
    } catch (error) {
      return Promise.reject(error);
    }
    const paths = [...new Set([ws.path, ...(merge ? [this.deps.project().repoRoot] : [])])];
    if (paths.some(this.#workspaceBusy))
      return Promise.reject(new Error("工作区已有执行、检查或合并，请稍后重试。"));
    this.#controlAgents.set(run.agentId, (this.#controlAgents.get(run.agentId) ?? 0) + 1);
    const controller = new AbortController();
    paths.forEach((path) => this.#reviewLocks.set(path, controller));
    const job = Promise.resolve()
      .then(() => action(run, ws, controller.signal))
      .finally(() => {
        paths.forEach((path) => this.#reviewLocks.delete(path));
        this.#reviewJobs.delete(job);
        const left = (this.#controlAgents.get(run.agentId) ?? 1) - 1;
        if (left) this.#controlAgents.set(run.agentId, left);
        else this.#controlAgents.delete(run.agentId);
      });
    this.#reviewJobs.add(job);
    return job;
  }
  readExecutionInputReceipt = (runId: string) => readExecutionInputReceipt(this.deps, runId);

  async inspectCandidate(input: CheckedCandidateInput): Promise<Review> {
    const merged = await readMergedCandidate(this.deps, input);
    if (merged) return merged;
    return this.#reviewOperation(input.runId, true, async (run, ws) => {
      const review = expectedReview(this.deps, input);
      if (run.outcome !== "done" || review.decision !== "pending")
        throw new Error("DESIGN_COMPARISON_CANDIDATE_UNAVAILABLE");
      await assertExecutionInput(this.deps, run);
      await assertReviewVersion(this.deps, review, ws);
      return expectedReview(this.deps, input);
    });
  }

  captureCandidateEvidence = async (input: CheckedCandidateInput) =>
    preserveCandidateEvidence(this.deps.store, await this.inspectCandidate(input));
  readCandidateEvidence = (binding: string) => readCandidateEvidence(this.deps.store, binding);

  async mergeCandidate(input: CheckedCandidateInput): Promise<Review> {
    const merged = await readMergedCandidate(this.deps, input);
    if (merged) return merged;
    return this.#reviewOperation(input.runId, true, async () => {
      expectedReview(this.deps, input);
      return mergeRun(this.deps, input.runId, { completeWork: false });
    });
  }

  merge(runId: string): Promise<Review> {
    return this.#reviewOperation(runId, true, () => mergeRun(this.deps, runId));
  }
  recheck(runId: string): Promise<Review> {
    return this.#reviewOperation(runId, false, async (run, ws, signal) => {
      const previous = this.deps.store.reviews.get(runId);
      if (run.outcome !== "done" || previous?.decision !== "pending")
        throw new Error("这份审查不能重新检查。");
      await assertExecutionInput(this.deps, run);
      const review = await verifyCandidate(this.deps, run, ws, signal);
      this.deps.store.reviews.set(runId, review);
      this.deps.store.emit("reviews", [runId]);
      this.deps.store.updateRun(runId, { changedFiles: review.files.length });
      this.deps.store.workspaces.set(ws.id, { ...ws, dirty: review.files.length > 0 });
      this.deps.store.emit("workspaces", [ws.id]);
      return review;
    });
  }
  async cleanWorkspaces<T>(action: () => Promise<T>): Promise<T> {
    if (
      this.#closing ||
      this.#admissionSealed ||
      this.#archiveLeases.size > 0 ||
      this.#cleaning ||
      this.#allocating ||
      this.#reviewLocks.size ||
      [...this.deps.store.runs.values()].some((run) => this.isLive(run) && run.workspaceId)
    )
      throw new Error("有执行、检查或合并正在使用工作区，请稍后清理。");
    this.#cleaning = true;
    const job = Promise.resolve().then(action);
    this.#reviewJobs.add(job);
    try {
      return await job;
    } finally {
      this.#reviewJobs.delete(job);
      this.#cleaning = false;
    }
  }

  reject(runId: string, reason: string, agents: readonly Agent[]): Promise<Review> {
    const agent = agents.find((item) => item.id === this.deps.store.runs.get(runId)?.agentId);
    try {
      if (agent) this.#assertAgentAdmission(agent);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.#reviewOperation(runId, false, () =>
      rejectRun(
        this.deps,
        {
          launch: (run, task, agent, ws) => this.#launch(run, task, agent, ws),
        },
        runId,
        reason,
        agents,
      ),
    );
  }
}
