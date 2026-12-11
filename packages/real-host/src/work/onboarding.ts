import {
  type InheritSource,
  createOnboardingState,
  onboardingExecutionVerified,
  onboardingBootstrapIntent,
  type OnboardingBootstrapIntent,
  ONBOARDING_STEP_ORDER,
  type BootstrapOnboardingInput,
  type ImportOnboardingInput,
  type ImportOnboardingResult,
  type OnboardingAcceptanceInput,
  type OnboardingAcceptedWorkEvidence,
  type OnboardingBootstrapRequest,
  type OnboardingCoordinator,
  type OnboardingDraft,
  type OnboardingFlow,
  type OnboardingRunEvidence,
  type OnboardingState,
  type OnboardingView,
  type OnboardingExecutionReceipt,
  type SaveOnboardingInput,
  type Run,
  type TurnOptions,
} from "@align/contracts";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout } from "node:timers/promises";

export interface OnboardingDeps {
  readonly repoRoot: string;
  readonly stateDir: string;
  readonly readAgent: (id: string) => Promise<OnboardingCoordinator | null>;
  readonly selectCoordinator?: (id: string) => Promise<void>;
  readonly beginRun: (input: {
    runId: string;
    requestId: string;
    agentId: string;
    brief: string;
    options: TurnOptions;
    intent: OnboardingBootstrapIntent;
  }) => Promise<Run>;
  readonly readEvidence: (runId: string) => Promise<OnboardingRunEvidence>;
  readonly readAcceptedWork?: (
    input: OnboardingAcceptanceInput,
  ) => Promise<OnboardingAcceptedWorkEvidence | null>;
  readonly now?: () => string;
}
interface Packet {
  readonly raw: string | null;
  readonly view: OnboardingView;
}
const MAX_BYTES = 8 * 1024 * 1024;
const writeQueues = new Map<string, Promise<unknown>>();
const terminal = (outcome: Run["outcome"]) =>
  ["done", "failed", "stopped", "interrupted"].includes(outcome);
const hash = (raw: string) => createHash("sha256").update(raw).digest("hex");
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid onboarding input");
  return value as Record<string, unknown>;
};
const text = (value: unknown, max = 65_536): string => {
  if (typeof value !== "string" || value.length > max) throw new Error("Invalid onboarding text");
  return value;
};
const id = (value: unknown) => {
  const result = text(value, 256);
  if (!result.trim()) throw new Error("Invalid onboarding identity");
  return result;
};
const nullableText = (value: unknown, max: number) => (value === null ? null : text(value, max));
function draftPatch(value: unknown): Partial<OnboardingDraft> {
  const patch = record(value);
  for (const [key, value] of Object.entries(patch)) {
    if (key === "step") {
      if (!ONBOARDING_STEP_ORDER.includes(value as OnboardingDraft["step"]))
        throw new Error("Invalid onboarding step");
    } else if (["intro", "runtimeSkipped"].includes(key)) {
      if (typeof value !== "boolean") throw new Error("Invalid onboarding flag");
    } else if (["goal", "focus", "template", "coordinatorAgentId"].includes(key))
      nullableText(value, key === "goal" || key === "focus" ? 8192 : 256);
    else if (["briefText", "runtimeId", "agentName", "model"].includes(key))
      text(value, key === "briefText" ? 65_536 : 256);
    else throw new Error("Unknown onboarding draft field");
  }
  return patch as Partial<OnboardingDraft>;
}
function flowPatch(value: unknown): Partial<OnboardingFlow> {
  const patch = record(value);
  for (const [key, value] of Object.entries(patch))
    if (
      !["skipped", "dismissed", "configurationCompleted"].includes(key) ||
      typeof value !== "boolean"
    )
      throw new Error("Invalid onboarding flow flag");
  return patch as Partial<OnboardingFlow>;
}
function optionsOf(value: unknown): TurnOptions {
  if (value === undefined) return {};
  const source = record(value);
  if (Object.keys(source).some((key) => !["model", "effort", "inherit"].includes(key)))
    throw new Error("Invalid onboarding turn option");
  if (
    source.inherit !== undefined &&
    (!Array.isArray(source.inherit) || !source.inherit.every((item) => typeof item === "string"))
  )
    throw new Error("Invalid onboarding turn option");
  return {
    ...(source.inherit === undefined ? {} : { inherit: [...(source.inherit as InheritSource[])] }),
    ...(source.model === undefined ? {} : { model: text(source.model, 256) }),
    ...(source.effort === undefined ? {} : { effort: text(source.effort, 256) }),
  };
}

function expected(value: unknown): asserts value is string | null {
  if (value !== null && (typeof value !== "string" || !value || value.length > 128))
    throw new Error("Invalid onboarding revision");
}
const equalIds = (a: readonly string[], b: readonly string[]) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** Project runtime state only. The auxiliary SQLite file is a crash-safe mutex with no tables. */
export class OnboardingCore {
  private readonly file: string;
  constructor(private readonly deps: OnboardingDeps) {
    this.file = join(deps.stateDir, "onboarding.json");
  }
  private now() {
    return this.deps.now?.() ?? new Date().toISOString();
  }
  private async raw(): Promise<string | null> {
    try {
      const file = await open(this.file, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > MAX_BYTES)
          throw new Error("Invalid onboarding state file");
        return await file.readFile("utf8");
      } finally {
        await file.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  private parse(raw: string | null): Packet {
    if (raw === null) return { raw, view: { state: null, revision: null } };
    const parsed = record(JSON.parse(raw));
    // A draft written before agents ran on the daemon's own permission model may still carry
    // `permission`; it means nothing now and is dropped.
    const { permission: _dropped, ...draft } = record(parsed.draft);
    const state = { ...parsed, draft } as unknown as OnboardingState;
    if (
      state.schemaVersion !== 1 ||
      state.repoRoot !== this.deps.repoRoot ||
      !Number.isSafeInteger(state.revision) ||
      state.revision < 1 ||
      !Number.isFinite(Date.parse(state.updatedAt)) ||
      !Array.isArray(state.requests)
    )
      throw new Error("Invalid onboarding state");
    draftPatch(state.draft);
    flowPatch(state.flow);
    if (
      Object.keys(state.draft).length !==
        Object.keys(createOnboardingState(this.deps.repoRoot, this.now()).draft).length ||
      Object.keys(state.flow).length !== 3
    )
      throw new Error("Incomplete onboarding state");
    const requestIds = new Set<string>(),
      runIds = new Set<string>();
    for (const request of state.requests) {
      id(request.requestId);
      id(request.runId);
      id(request.agentId);
      text(request.brief);
      optionsOf(request.options);
      onboardingBootstrapIntent(request.intent);
      if (
        requestIds.has(request.requestId) ||
        runIds.has(request.runId) ||
        !["allocated", "started", "terminal", "launch_failed"].includes(request.phase) ||
        !Number.isFinite(Date.parse(request.allocatedAt))
      )
        throw new Error("Invalid onboarding request ledger");
      requestIds.add(request.requestId);
      runIds.add(request.runId);
    }
    if (
      state.firstExecution !== null &&
      (!onboardingExecutionVerified(state.firstExecution) ||
        !runIds.has(state.firstExecution.runId))
    )
      throw new Error("Unverified onboarding execution receipt");
    if (state.firstProposalDraft !== null && !runIds.has(state.firstProposalDraft.runId))
      throw new Error("Invalid onboarding proposal receipt");
    if (state.firstAcceptedWork !== null && !runIds.has(state.firstAcceptedWork.runId))
      throw new Error("Invalid onboarding acceptance receipt");
    return {
      raw,
      view: {
        state: {
          ...state,
          requests: state.requests.map((request) => ({
            ...request,
            intent: onboardingBootstrapIntent(request.intent),
          })),
        },
        revision: hash(raw),
      },
    };
  }
  private async packet() {
    return this.parse(await this.raw());
  }
  read = async (): Promise<OnboardingView> => (await this.packet()).view;
  private async locked<T>(action: (packet: Packet) => Promise<T>): Promise<T> {
    const previous = writeQueues.get(this.file) ?? Promise.resolve();
    const operation = previous.catch(() => undefined).then(() => this.processLocked(action));
    writeQueues.set(this.file, operation);
    try {
      return await operation;
    } finally {
      if (writeQueues.get(this.file) === operation) writeQueues.delete(this.file);
    }
  }
  private async processLocked<T>(action: (packet: Packet) => Promise<T>): Promise<T> {
    await mkdir(this.deps.stateDir, { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(join(this.deps.stateDir, "onboarding.lock.sqlite"));
    db.exec("PRAGMA busy_timeout=0");
    const deadline = Date.now() + 30_000;
    try {
      for (;;) {
        try {
          db.exec("BEGIN IMMEDIATE");
          break;
        } catch (error) {
          if (
            !/database is (?:locked|busy)/i.test(
              error instanceof Error ? error.message : String(error),
            )
          )
            throw error;
          if (Date.now() >= deadline)
            throw new Error("Onboarding is busy; retry after the current operation");
          await setTimeout(15);
        }
      }
      try {
        const result = await action(await this.packet());
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } finally {
      db.close();
    }
  }
  private check(packet: Packet, revision: unknown) {
    expected(revision);
    if (packet.view.revision !== revision) throw new Error("ONBOARDING_CONFLICT");
  }
  private async write(packet: Packet, state: OnboardingState): Promise<Packet> {
    const next = {
      ...state,
      revision: (packet.view.state?.revision ?? 0) + 1,
      updatedAt: this.now(),
    };
    const raw = JSON.stringify(next) + "\n";
    if (Buffer.byteLength(raw) > MAX_BYTES)
      throw new Error("Onboarding state exceeds its size limit");
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    try {
      const file = await open(
        temporary,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o600,
      );
      try {
        await file.writeFile(raw);
        await file.sync();
      } finally {
        await file.close();
      }
      if ((await this.raw()) !== packet.raw) throw new Error("ONBOARDING_CONFLICT");
      await rename(temporary, this.file);
      try {
        const directory = await open(this.deps.stateDir, constants.O_RDONLY);
        try {
          await directory.sync();
        } finally {
          await directory.close();
        }
      } catch (error) {
        if (
          !["EINVAL", "ENOTSUP", "EPERM", "EISDIR"].includes(
            (error as NodeJS.ErrnoException).code ?? "",
          )
        )
          throw error;
      }
      if ((await this.raw()) !== raw) throw new Error("Onboarding write readback failed");
      return this.parse(raw);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  private async coordinator(agentId: string) {
    const agent = await this.deps.readAgent(agentId);
    if (!agent || agent.id !== agentId || agent.archived || agent.role !== "coordinator")
      throw new Error("Selected Coordinator is unavailable");
    return agent;
  }
  async save(input: SaveOnboardingInput): Promise<OnboardingView> {
    record(input);
    expected(input.expectedRevision);
    const draft = input.draft === undefined ? {} : draftPatch(input.draft),
      flow = input.flow === undefined ? {} : flowPatch(input.flow);
    return this.locked(async (packet) => {
      this.check(packet, input.expectedRevision);
      if (draft.coordinatorAgentId) {
        await this.coordinator(draft.coordinatorAgentId);
        await this.deps.selectCoordinator?.(draft.coordinatorAgentId);
      }
      const current = packet.view.state ?? createOnboardingState(this.deps.repoRoot, this.now());
      const next = {
        ...current,
        draft: { ...current.draft, ...draft },
        flow: { ...current.flow, ...flow },
      };
      if (packet.view.state && JSON.stringify(next) === JSON.stringify(packet.view.state))
        return packet.view;
      return (await this.write(packet, next)).view;
    });
  }
  async importLegacy(input: ImportOnboardingInput): Promise<ImportOnboardingResult> {
    record(input);
    if (input.sourceRepoRoot !== this.deps.repoRoot)
      throw new Error("Legacy onboarding belongs to another project");
    const legacy = record(input.legacy);
    if (Object.keys(legacy).length !== 6 || typeof legacy.skipped !== "boolean")
      throw new Error("Invalid legacy onboarding draft");
    const patch = draftPatch({
      intro: legacy.intro,
      goal: legacy.goal,
      focus: legacy.focus,
      template: legacy.template,
      runtimeSkipped: legacy.skipped,
      briefText: legacy.briefText,
    });
    return this.locked(async (packet) => {
      if (packet.view.state) return { view: packet.view, imported: false };
      const current = createOnboardingState(this.deps.repoRoot, this.now());
      const step = patch.intro
        ? "welcome"
        : patch.goal === null
          ? "goal"
          : patch.template === null
            ? "template"
            : "runtime";
      return {
        view: (
          await this.write(packet, { ...current, draft: { ...current.draft, ...patch, step } })
        ).view,
        imported: true,
      };
    });
  }
  private execution(
    request: OnboardingBootstrapRequest,
    evidence: OnboardingRunEvidence,
  ): OnboardingExecutionReceipt | null {
    const run = evidence.run;
    if (!run) return null;
    if (run.id !== request.runId || run.agentId !== request.agentId)
      throw new Error("Onboarding evidence belongs to another execution");
    return {
      runId: run.id,
      agentId: run.agentId,
      source: evidence.source,
      outcome: run.outcome,
      startedAt: run.startedAt,
      endedAt: run.endedAt,
      nativeSessionId:
        evidence.native?.runId === run.id && evidence.native.sessionId.trim()
          ? evidence.native.sessionId
          : null,
      responseText:
        evidence.response?.runId === run.id ? evidence.response.text.trim().slice(0, 8192) : "",
      observedAt: this.now(),
    };
  }
  private async reconcile(state: OnboardingState): Promise<OnboardingState> {
    let firstExecution = state.firstExecution,
      firstProposalDraft = state.firstProposalDraft;
    const requests: OnboardingBootstrapRequest[] = [];
    for (const request of state.requests) {
      const evidence = await this.deps.readEvidence(request.runId);
      const observed = this.execution(request, evidence);
      // A later continuation of the same Run cannot replace the first terminal attempt receipt.
      const execution =
        request.execution && terminal(request.execution.outcome) ? request.execution : observed;
      let next = request;
      if (execution) {
        const comparable = (value: OnboardingExecutionReceipt | null) =>
          value ? JSON.stringify({ ...value, observedAt: "" }) : "";
        const stable =
          comparable(execution) === comparable(request.execution) ? request.execution! : execution;
        next = {
          ...request,
          execution: stable,
          startedAt: request.startedAt ?? execution.startedAt,
          phase: terminal(execution.outcome) ? "terminal" : "started",
        };
        if (!firstExecution && onboardingExecutionVerified(stable)) firstExecution = stable;
      }
      const proposal = evidence.proposalDraft;
      if (
        !firstProposalDraft &&
        proposal &&
        proposal.runId === request.runId &&
        proposal.inboxItemId &&
        proposal.areaIds.length + proposal.taskIds.length > 0
      )
        firstProposalDraft = { ...proposal, source: evidence.source, observedAt: this.now() };
      requests.push(next);
    }
    return { ...state, requests, firstExecution, firstProposalDraft };
  }
  private async refreshed(packet: Packet): Promise<Packet> {
    if (!packet.view.state) return packet;
    const next = await this.reconcile(packet.view.state);
    return JSON.stringify(next) === JSON.stringify(packet.view.state)
      ? packet
      : this.write(packet, next);
  }
  async refresh(): Promise<OnboardingView> {
    if (!(await this.read()).state) return { state: null, revision: null };
    return this.locked(async (packet) => (await this.refreshed(packet)).view);
  }
  async bootstrap(input: BootstrapOnboardingInput): Promise<OnboardingView> {
    record(input);
    expected(input.expectedRevision);
    const requestId = id(input.requestId),
      agentId = id(input.agentId),
      brief = text(input.brief),
      options = optionsOf(input.options),
      intent = onboardingBootstrapIntent(input.intent);
    if (!brief.trim()) throw new Error("Onboarding brief is empty");
    return this.locked(async (initial) => {
      let packet = initial;
      let state = packet.view.state ?? createOnboardingState(this.deps.repoRoot, this.now());
      let request = state.requests.find((request) => request.requestId === requestId);
      if (request) {
        if (
          request.intent !== intent ||
          request.agentId !== agentId ||
          request.brief !== brief ||
          request.options.model !== options.model ||
          request.options.effort !== options.effort ||
          JSON.stringify(request.options.inherit) !== JSON.stringify(options.inherit)
        )
          throw new Error("ONBOARDING_REQUEST_CONFLICT");
        packet = await this.refreshed(packet);
        state = packet.view.state!;
        request = state.requests.find((request) => request.requestId === requestId)!;
        if (request.phase !== "allocated") return packet.view;
      } else {
        this.check(packet, input.expectedRevision);
        await this.coordinator(agentId);
        await this.deps.selectCoordinator?.(agentId);
        request = {
          intent,
          requestId,
          runId: randomUUID(),
          agentId,
          brief,
          options,
          allocatedAt: this.now(),
          startedAt: null,
          phase: "allocated",
          launchError: null,
          execution: null,
        };
        state = {
          ...state,
          draft: { ...state.draft, coordinatorAgentId: agentId, briefText: brief },
          requests: [...state.requests, request],
        };
        packet = await this.write(packet, state);
        state = packet.view.state!;
      }
      try {
        await this.coordinator(agentId);
        const run = await this.deps.beginRun({
          intent: request.intent,
          runId: request.runId,
          requestId,
          agentId,
          brief,
          options,
        });
        if (run.id !== request.runId || run.agentId !== agentId)
          throw new Error("Bootstrap returned another execution");
        request = { ...request, phase: "started", startedAt: run.startedAt };
      } catch (error) {
        request = {
          ...request,
          phase: "launch_failed",
          launchError: (error instanceof Error ? error.message : String(error)).slice(0, 1024),
        };
      }
      packet = await this.write(packet, {
        ...state,
        requests: state.requests.map((item) => (item.requestId === requestId ? request! : item)),
      });
      return (await this.refreshed(packet)).view;
    });
  }
  async recordAccepted(input: OnboardingAcceptanceInput): Promise<OnboardingView> {
    const before = await this.read();
    if (!before.state?.requests.some((request) => request.runId === input.runId)) return before;
    return this.locked(async (packet) => {
      if (!packet.view.state?.requests.some((request) => request.runId === input.runId))
        return packet.view;
      const proof = await this.deps.readAcceptedWork?.(input);
      if (
        !proof ||
        proof.runId !== input.runId ||
        proof.inboxItemId !== input.inboxItemId ||
        !equalIds(
          proof.areas.map((area) => area.id),
          input.areaIds,
        ) ||
        !equalIds(
          proof.tasks.map((task) => task.id),
          input.taskIds,
        ) ||
        proof.areas.length + proof.tasks.length === 0
      )
        throw new Error("Onboarding work acceptance is unverified");
      packet = await this.refreshed(packet);
      const state = packet.view.state!;
      if (state.firstAcceptedWork) return packet.view;
      const source = (await this.deps.readEvidence(input.runId)).source;
      return (
        await this.write(packet, {
          ...state,
          firstAcceptedWork: { ...proof, source, observedAt: this.now() },
        })
      ).view;
    });
  }
}
