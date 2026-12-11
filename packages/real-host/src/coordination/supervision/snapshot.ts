import type {
  ContentVersion,
  ConversationResultView,
  ConversationTurnInput,
  ConversationView,
  InboxItem,
  Project,
  Review,
  Run,
  SupervisionChange,
  SupervisionEvidence,
  SupervisionExecutionInput,
  SupervisionReadback,
  SupervisionSnapshot,
  SupervisionState,
  SupervisionUpdate,
  Task,
  TimelineEvent,
  WorkMaterials,
  Workspace,
} from "@align/contracts";
import { createHash } from "node:crypto";

import { ImmutableFiles } from "../../work/immutable-files.js";

export interface ExecutionInputComponents {
  readonly workRevision: string;
  readonly dependencyRevisions: readonly {
    readonly id: string;
    readonly revision: string;
    readonly fulfilled: boolean;
  }[];
  readonly checksRevision: string;
  readonly materialRevisions: readonly { readonly path: string; readonly revision: string }[];
  readonly scopeRevisions: readonly { readonly id: string; readonly revision: string }[];
}

export interface ExecutionInputReadback {
  readonly status: "current" | "stale" | "unrecorded" | "unavailable";
  readonly recordedBasis: string | null;
  readonly currentBasis: string | null;
  readonly stale: boolean | null;
  readonly components: ExecutionInputComponents | null;
  readonly recordedComponents: ExecutionInputComponents | null;
  readonly reason?: string;
}

export interface SupervisionSnapshotDeps {
  readonly project: () => Promise<Project>;
  readonly tasks: () => Promise<readonly Task[]>;
  readonly runs: () => readonly Run[];
  readonly workspaces: () => readonly Workspace[];
  readonly inbox: () => readonly InboxItem[];
  readonly reviews: () => readonly Review[];
  readonly history: (runId: string) => readonly TimelineEvent[];
  readonly conversations: () => Promise<readonly ConversationView[]>;
  readonly conversationInputs?: (
    conversationIds: ReadonlySet<string>,
  ) => Promise<readonly ConversationTurnInput[]>;
  readonly results: () => Promise<readonly ConversationResultView[]>;
  readonly materials: (workId: string) => Promise<WorkMaterials>;
  readonly materialVersions: (materials: WorkMaterials) => Promise<readonly ContentVersion[]>;
  readonly executionInput: (runId: string) => Promise<ExecutionInputReadback>;
  readonly targetRevision?: (branch: string) => Promise<string | null>;
  readonly targetContains?: (ancestor: string, descendant: string) => Promise<boolean | null>;
  readonly now?: () => Date;
  readonly quietAfterMs?: number;
}

interface JournalRecord {
  readonly version: 1;
  readonly workId: string;
  readonly snapshot: SupervisionSnapshot;
  readonly update: SupervisionUpdate;
  readonly deliveryId: string;
  readonly runId: string;
  readonly messageId: string;
  readonly wakeOutcome: "started" | "queued" | "failed";
  readonly deliveredAt: string;
}

interface BaselineRecord {
  readonly version: 1;
  readonly workId: string;
  readonly snapshot: SupervisionSnapshot;
  readonly recordedAt: string;
}

interface SupersededRecord {
  readonly version: 1;
  readonly workId: string;
  readonly deliveryId: string;
  readonly currentSnapshotRevision: string;
  readonly supersededAt: string;
}

export interface SupervisionDeliveryPlan {
  readonly version: 1;
  readonly deliveryId: string;
  readonly workId: string;
  readonly recipientId: string;
  readonly snapshotRevision: string;
  readonly payload: string;
  readonly payloadFingerprint: string;
  readonly snapshot: SupervisionSnapshot;
  readonly update: SupervisionUpdate;
  readonly createdAt: string;
}

export interface SupervisionDeliveryReceipt {
  readonly deliveryId: string;
  readonly runId: string;
  readonly messageId: string;
  readonly wakeOutcome: "started" | "queued" | "failed";
}

const revision = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

const evidenceRevision = (value: unknown) => revision(value);
const checkStatus = (value: string): "passed" | "failed" | "pending" =>
  value === "passed" ? "passed" : value === "failed" ? "failed" : "pending";

const runTitle = (run: Run, language: "zh" | "en") => {
  if (run.summary) return run.summary;
  const labels =
    language === "zh"
      ? {
          running: "执行进行中",
          waiting_human: "等待用户处理",
          done: "执行已结束",
          failed: "执行失败",
          stopped: "执行已停止",
          interrupted: "执行已中断",
        }
      : {
          running: "Execution running",
          waiting_human: "Waiting for the user",
          done: "Execution finished",
          failed: "Execution failed",
          stopped: "Execution stopped",
          interrupted: "Execution interrupted",
        };
  return labels[run.outcome];
};

function executionView(readback: ExecutionInputReadback): SupervisionExecutionInput {
  return {
    status: readback.status,
    recordedBasis: readback.recordedBasis,
    currentBasis: readback.currentBasis,
    stale: readback.stale,
    workRevision: readback.components?.workRevision ?? null,
    recordedWorkRevision: readback.recordedComponents?.workRevision ?? null,
    dependencies: readback.components?.dependencyRevisions ?? [],
    recordedDependencies: readback.recordedComponents?.dependencyRevisions ?? [],
    checksRevision: readback.components?.checksRevision ?? null,
    recordedChecksRevision: readback.recordedComponents?.checksRevision ?? null,
    materials:
      readback.components?.materialRevisions.map(({ path, revision }) => ({
        id: path,
        revision,
      })) ?? [],
    recordedMaterials:
      readback.recordedComponents?.materialRevisions.map(({ path, revision }) => ({
        id: path,
        revision,
      })) ?? [],
    scopes: readback.components?.scopeRevisions ?? [],
    recordedScopes: readback.recordedComponents?.scopeRevisions ?? [],
    ...(readback.reason ? { reason: readback.reason } : {}),
  };
}

function supervisionState(
  run: Run | undefined,
  workspace: Workspace | undefined,
  review: Review | undefined,
  requests: readonly InboxItem[],
  events: readonly TimelineEvent[],
  input: SupervisionExecutionInput,
  candidateStale: boolean,
  now: Date,
  quietAfterMs: number,
): SupervisionState {
  if (!run) return "not_started";
  if (input.status === "stale" || candidateStale) return "stale";
  if (run.outcome === "waiting_human" || requests.length) return "waiting_human";
  if (run.outcome === "running") {
    if (workspace?.setupPhase === "pending") return "setup";
    if (quietAfterMs > 0 && now.getTime() - Date.parse(run.lastActivity) >= quietAfterMs)
      return "quiet";
    return "running";
  }
  if (run.outcome === "failed") return "failed";
  if (run.outcome === "stopped") {
    const stopped = [...events]
      .reverse()
      .find((event) => event.kind === "turn" && event.phase === "stopped");
    return stopped?.kind === "turn" && stopped.stopReason === "cancelled" ? "cancelled" : "stopped";
  }
  if (run.outcome === "interrupted") return "stopped";
  if (review?.decision === "pending" || review?.decision === "rejected") return "review";
  return "done";
}

function meaningful(snapshot: Omit<SupervisionSnapshot, "digest">): unknown {
  const latestRun = snapshot.latestRun
    ? { ...snapshot.latestRun, lastActivityAt: undefined }
    : null;
  return {
    ...snapshot,
    observedAt: undefined,
    latestRun,
    candidateTarget:
      snapshot.candidateTarget?.relation === "contains"
        ? { ...snapshot.candidateTarget, currentCommit: undefined }
        : snapshot.candidateTarget,
    evidence: snapshot.evidence.map(({ at: _at, ...item }) => item),
  };
}

function changes(previous: SupervisionSnapshot | null, current: SupervisionSnapshot) {
  const result: SupervisionChange[] = [];
  const add = (
    kind: SupervisionChange["kind"],
    id: string,
    beforeRevision: string | null,
    afterRevision: string | null,
    evidenceIds: readonly string[],
  ) => result.push({ kind, id, beforeRevision, afterRevision, evidenceIds });
  if (!previous || previous.state !== current.state)
    add("status", current.workId, previous?.state ?? null, current.state, [
      current.latestRun?.evidenceId ?? `work:${current.workId}`,
    ]);
  const beforeWork = previous
    ? (previous.executionInput.workRevision ?? previous.workRevision)
    : current.executionInput.recordedWorkRevision;
  const afterWork = current.executionInput.workRevision ?? current.workRevision;
  if (beforeWork !== null && beforeWork !== afterWork)
    add("work", current.workId, beforeWork, afterWork, [`work:${current.workId}`]);
  if (previous && previous.workStatus !== current.workStatus)
    add("work_status", current.workId, previous.workStatus, current.workStatus, [
      `work:${current.workId}`,
    ]);
  if (previous && previous.workResultRevision !== current.workResultRevision)
    add("work_result", current.workId, previous.workResultRevision, current.workResultRevision, [
      `result:work:${current.workId}`,
      ...current.workChecks.map((check) => check.evidenceId),
    ]);
  const beforeDependencyItems = previous
    ? previous.executionInput.dependencies.length
      ? previous.executionInput.dependencies
      : previous.dependencies
    : current.executionInput.recordedDependencies;
  const dependencyBaselineKnown =
    previous !== null || current.executionInput.recordedWorkRevision !== null;
  const afterDependencyItems = current.executionInput.dependencies.length
    ? current.executionInput.dependencies
    : current.dependencies;
  const beforeDependencies = new Map(beforeDependencyItems.map((item) => [item.id, item]));
  for (const dependency of afterDependencyItems) {
    const before = beforeDependencies.get(dependency.id);
    if (
      before &&
      (before.revision !== dependency.revision || before.fulfilled !== dependency.fulfilled)
    )
      add("dependency", dependency.id, before.revision, dependency.revision, [
        `dependency:${dependency.id}`,
      ]);
    else if (!before && dependencyBaselineKnown)
      add("dependency", dependency.id, null, dependency.revision, [`dependency:${dependency.id}`]);
    beforeDependencies.delete(dependency.id);
  }
  if (dependencyBaselineKnown)
    for (const dependency of beforeDependencies.values())
      add("dependency", dependency.id, dependency.revision, null, [`dependency:${dependency.id}`]);
  const beforeChecks = previous
    ? previous.checkConfigurationRevision
    : current.executionInput.recordedChecksRevision;
  if (beforeChecks !== null && beforeChecks !== current.checkConfigurationRevision)
    add(
      "checks",
      current.workId,
      beforeChecks,
      current.checkConfigurationRevision,
      current.checks.map((item) => item.evidenceId),
    );
  const componentChanges = (
    kind: "material" | "scope",
    currentItems: readonly { id: string; revision: string }[],
    beforeItems: readonly { id: string; revision: string }[],
    baselineKnown: boolean,
  ) => {
    const recorded = new Map(beforeItems.map((item) => [item.id, item.revision]));
    for (const item of currentItems) {
      const before = recorded.get(item.id);
      if (before !== undefined && before !== item.revision)
        add(kind, item.id, before, item.revision, [`execution-${kind}:${item.id}`]);
      else if (before === undefined && baselineKnown)
        add(kind, item.id, null, item.revision, [`execution-${kind}:${item.id}`]);
      recorded.delete(item.id);
    }
    if (baselineKnown)
      for (const [id, before] of recorded) add(kind, id, before, null, [`execution-${kind}:${id}`]);
  };
  componentChanges(
    "material",
    current.executionInput.materials,
    previous ? previous.executionInput.materials : current.executionInput.recordedMaterials,
    previous !== null || current.executionInput.recordedWorkRevision !== null,
  );
  componentChanges(
    "scope",
    current.executionInput.scopes,
    previous ? previous.executionInput.scopes : current.executionInput.recordedScopes,
    previous !== null || current.executionInput.recordedWorkRevision !== null,
  );
  const beforeCandidate = previous
    ? previous.candidateRevision
    : current.candidateTarget?.stale
      ? current.candidateTarget.recordedCommit
      : null;
  const afterCandidate = previous
    ? current.candidateRevision
    : (current.candidateTarget?.currentCommit ?? null);
  if (beforeCandidate !== null && beforeCandidate !== afterCandidate)
    add("candidate", current.workId, beforeCandidate, afterCandidate, [
      ...(current.evidence.find((item) => item.kind === "review")?.id
        ? [current.evidence.find((item) => item.kind === "review")!.id]
        : []),
    ]);
  const covered = new Set(["work", "dependency", "check", "review"]);
  const coveredEvidence = (item: { id: string; kind: string }) =>
    covered.has(item.kind) || item.id.startsWith("execution-material:");
  const beforeEvidence = new Map(previous?.evidence.map((item) => [item.id, item.revision]));
  for (const item of current.evidence) {
    const before = beforeEvidence.get(item.id);
    if (!coveredEvidence(item) && before !== item.revision)
      add("fact", item.id, before ?? null, item.revision, [item.id]);
    beforeEvidence.delete(item.id);
  }
  if (previous)
    for (const [id, before] of beforeEvidence)
      if (!coveredEvidence(previous.evidence.find((item) => item.id === id) ?? { id, kind: "" }))
        add("fact", id, before, null, [id]);
  return result;
}

class SupervisionJournal {
  readonly #files: ImmutableFiles;
  constructor(stateDir: string) {
    this.#files = new ImmutableFiles(stateDir);
  }
  #directory(workId: string) {
    return `supervision/${revision(workId).slice(0, 32)}`;
  }
  async plans(workId: string): Promise<readonly SupervisionDeliveryPlan[]> {
    const directory = `${this.#directory(workId)}/plans`;
    const plans: SupervisionDeliveryPlan[] = [];
    for (const file of await this.#files.list(directory)) {
      if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
      const raw = await this.#files.read(`${directory}/${file}`);
      if (!raw) continue;
      try {
        const plan = JSON.parse(raw) as SupervisionDeliveryPlan;
        if (
          plan.version === 1 &&
          plan.workId === workId &&
          plan.deliveryId === file.slice(0, -5) &&
          plan.payloadFingerprint === revision(plan.payload)
        )
          plans.push(plan);
      } catch {
        // Invalid state is never interpreted as a delivered supervision turn.
      }
    }
    return plans.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async receipt(workId: string, deliveryId: string): Promise<JournalRecord | null> {
    const raw = await this.#files.read(`${this.#directory(workId)}/receipts/${deliveryId}.json`);
    if (!raw) return null;
    try {
      const record = JSON.parse(raw) as JournalRecord;
      return record.version === 1 &&
        record.workId === workId &&
        record.deliveryId === deliveryId &&
        record.snapshot?.digest
        ? record
        : null;
    } catch {
      return null;
    }
  }
  async superseded(workId: string, deliveryId: string): Promise<SupersededRecord | null> {
    const raw = await this.#files.read(`${this.#directory(workId)}/superseded/${deliveryId}.json`);
    if (!raw) return null;
    try {
      const record = JSON.parse(raw) as SupersededRecord;
      return record.version === 1 && record.workId === workId && record.deliveryId === deliveryId
        ? record
        : null;
    } catch {
      return null;
    }
  }
  async supersede(plan: SupervisionDeliveryPlan, currentSnapshotRevision: string) {
    const record: SupersededRecord = {
      version: 1,
      workId: plan.workId,
      deliveryId: plan.deliveryId,
      currentSnapshotRevision,
      supersededAt: new Date().toISOString(),
    };
    const path = `${this.#directory(plan.workId)}/superseded/${plan.deliveryId}.json`;
    const saved = JSON.parse(
      await this.#files.create(path, JSON.stringify(record)),
    ) as SupersededRecord;
    if (
      saved.deliveryId !== plan.deliveryId ||
      saved.currentSnapshotRevision !== currentSnapshotRevision
    )
      throw new Error("Supervision supersession readback failed");
  }
  async latest(workId: string): Promise<JournalRecord | null> {
    const records = await Promise.all(
      (await this.plans(workId)).map((plan) => this.receipt(workId, plan.deliveryId)),
    );
    return (
      records
        .filter((record): record is JournalRecord => Boolean(record))
        .sort((a, b) => a.deliveredAt.localeCompare(b.deliveredAt))
        .at(-1) ?? null
    );
  }
  async latestBaseline(workId: string): Promise<BaselineRecord | null> {
    const directory = `${this.#directory(workId)}/baselines`;
    const records: BaselineRecord[] = [];
    for (const file of await this.#files.list(directory)) {
      if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
      const raw = await this.#files.read(`${directory}/${file}`);
      if (!raw) continue;
      try {
        const record = JSON.parse(raw) as BaselineRecord;
        if (
          record.version === 1 &&
          record.workId === workId &&
          record.snapshot?.digest === file.slice(0, -5)
        )
          records.push(record);
      } catch {
        // A damaged baseline is unknown, never evidence that something was delivered.
      }
    }
    return records.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)).at(-1) ?? null;
  }
  async checkpoint(workId: string): Promise<BaselineRecord | JournalRecord | null> {
    const [baseline, delivered] = await Promise.all([
      this.latestBaseline(workId),
      this.latest(workId),
    ]);
    if (!baseline) return delivered;
    if (!delivered) return baseline;
    return baseline.recordedAt > delivered.deliveredAt ? baseline : delivered;
  }
  async baseline(workId: string, snapshot: SupervisionSnapshot) {
    const record: BaselineRecord = {
      version: 1,
      workId,
      snapshot,
      recordedAt: new Date().toISOString(),
    };
    const path = `${this.#directory(workId)}/baselines/${snapshot.digest}.json`;
    const saved = JSON.parse(
      await this.#files.create(path, JSON.stringify(record)),
    ) as BaselineRecord;
    if (saved.workId !== workId || saved.snapshot?.digest !== snapshot.digest)
      throw new Error("Supervision baseline readback failed");
  }
  async plan(
    workId: string,
    recipientId: string,
    snapshot: SupervisionSnapshot,
    update: SupervisionUpdate,
    payload: string,
  ) {
    const deliveryId = revision({
      workId,
      recipientId,
      from: update.previousDigest,
      to: update.digest,
    });
    const plan: SupervisionDeliveryPlan = {
      version: 1,
      deliveryId,
      workId,
      recipientId,
      snapshotRevision: snapshot.digest,
      payload,
      payloadFingerprint: revision(payload),
      snapshot,
      update,
      createdAt: new Date().toISOString(),
    };
    const path = `${this.#directory(workId)}/plans/${deliveryId}.json`;
    const encoded = JSON.stringify(plan);
    const saved = await this.#files.create(path, encoded);
    const readback = JSON.parse(saved) as SupervisionDeliveryPlan;
    if (
      readback.deliveryId !== deliveryId ||
      readback.payloadFingerprint !== plan.payloadFingerprint ||
      readback.snapshotRevision !== snapshot.digest
    )
      throw new Error("Supervision delivery plan changed");
    return readback;
  }
  async delivered(plan: SupervisionDeliveryPlan, receipt: SupervisionDeliveryReceipt) {
    const existing = await this.receipt(plan.workId, plan.deliveryId);
    if (existing) return existing;
    if (receipt.deliveryId !== plan.deliveryId || !receipt.runId || !receipt.messageId)
      throw new Error("Supervision wake readback changed");
    const deliveredAt = new Date().toISOString();
    const record: JournalRecord = {
      version: 1,
      workId: plan.workId,
      snapshot: plan.snapshot,
      update: plan.update,
      deliveryId: plan.deliveryId,
      runId: receipt.runId,
      messageId: receipt.messageId,
      wakeOutcome: receipt.wakeOutcome,
      deliveredAt,
    };
    const path = `${this.#directory(plan.workId)}/receipts/${plan.deliveryId}.json`;
    const encoded = JSON.stringify(record);
    if ((await this.#files.create(path, encoded)) !== encoded)
      throw new Error("Supervision delivery readback failed");
    return record;
  }
}

/** Reads authoritative facts and records only supervision turns that were really delivered. */
export class SupervisionSnapshots {
  readonly #journal: SupervisionJournal;
  readonly #deps: SupervisionSnapshotDeps;
  #pending: Promise<unknown> = Promise.resolve();
  constructor(stateDir: string, deps: SupervisionSnapshotDeps) {
    this.#journal = new SupervisionJournal(stateDir);
    this.#deps = deps;
  }

  inspect(workId: string): Promise<SupervisionReadback> {
    return this.#serial(() => this.#inspect(workId));
  }

  /** First startup observes settled history without turning every old fact into a new Agent turn. */
  bootstrap(workId: string, actionable: boolean): Promise<boolean> {
    return this.#serial(async () => {
      const plans = await this.#journal.plans(workId);
      const receipts = await Promise.all(
        plans.map((plan) => this.#journal.receipt(workId, plan.deliveryId)),
      );
      const superseded = await Promise.all(
        plans.map((plan) => this.#journal.superseded(workId, plan.deliveryId)),
      );
      if (receipts.some((receipt, index) => receipt === null && superseded[index] === null))
        return true;
      if (await this.#journal.checkpoint(workId)) return true;
      if (actionable) return true;
      await this.#journal.baseline(workId, await this.#snapshot(workId));
      return false;
    });
  }

  async deliver(
    workId: string,
    recipientId: string,
    payload: (readback: SupervisionReadback) => string,
    publish: (plan: SupervisionDeliveryPlan) => Promise<SupervisionDeliveryReceipt>,
    readback: (deliveryId: string) => Promise<SupervisionDeliveryReceipt | null>,
  ) {
    return this.#serial(async () => {
      const observed = await this.#snapshot(workId);
      for (const pending of await this.#journal.plans(workId)) {
        if (await this.#journal.receipt(workId, pending.deliveryId)) continue;
        if (await this.#journal.superseded(workId, pending.deliveryId)) continue;
        const accepted = await readback(pending.deliveryId);
        if (accepted) await this.#journal.delivered(pending, accepted);
        else if (pending.snapshotRevision !== observed.digest)
          await this.#journal.supersede(pending, observed.digest);
        else await this.#publish(pending, publish, readback);
      }
      const current = await this.#inspect(workId);
      if (!current.pendingUpdate) {
        const delivered = await this.#journal.latest(workId);
        if (delivered && delivered.wakeOutcome !== "started") {
          const plan = (await this.#journal.plans(workId)).find(
            (item) => item.deliveryId === delivered.deliveryId,
          );
          const currentReceipt = plan ? await readback(plan.deliveryId) : null;
          if (plan && currentReceipt?.wakeOutcome !== "started")
            await this.#publish(plan, publish, readback, true);
        }
        return false;
      }
      const plan = await this.#journal.plan(
        workId,
        recipientId,
        current.snapshot,
        current.pendingUpdate,
        payload(current),
      );
      await this.#publish(plan, publish, readback);
      return true;
    });
  }

  async #publish(
    plan: SupervisionDeliveryPlan,
    publish: (plan: SupervisionDeliveryPlan) => Promise<SupervisionDeliveryReceipt>,
    readback: (deliveryId: string) => Promise<SupervisionDeliveryReceipt | null>,
    retryWake = false,
  ) {
    const existing = await readback(plan.deliveryId);
    if (existing && !retryWake) {
      await this.#journal.delivered(plan, existing);
      if (existing.wakeOutcome !== "failed") return;
    }
    let failure: unknown;
    try {
      await publish(plan);
    } catch (error) {
      failure = error;
    }
    const receipt = await readback(plan.deliveryId);
    if (!receipt) throw new Error("Supervision wake has no durable readback");
    await this.#journal.delivered(plan, receipt);
    if (failure && receipt.wakeOutcome !== "failed") return;
    if (failure) throw failure;
  }

  #serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.#pending.then(operation);
    this.#pending = next.catch(() => undefined);
    return next;
  }

  async #inspect(workId: string): Promise<SupervisionReadback> {
    const snapshot = await this.#snapshot(workId);
    const delivered = await this.#journal.latest(workId);
    const checkpoint = await this.#journal.checkpoint(workId);
    const pendingUpdate =
      checkpoint?.snapshot.digest === snapshot.digest
        ? null
        : {
            previousDigest: checkpoint?.snapshot.digest ?? null,
            digest: snapshot.digest,
            changes: changes(checkpoint?.snapshot ?? null, snapshot),
          };
    return {
      snapshot,
      pendingUpdate,
      lastDeliveredUpdate: delivered?.update ?? null,
    };
  }

  async #snapshot(workId: string): Promise<SupervisionSnapshot> {
    const [project, tasks, conversations, results, materials] = await Promise.all([
      this.#deps.project(),
      this.#deps.tasks(),
      this.#deps.conversations(),
      this.#deps.results(),
      this.#deps.materials(workId),
    ]);
    const work = tasks.find((item) => item.id === workId);
    if (!work) throw new Error(`Unknown supervised work: ${workId}`);
    const runs = this.#deps
      .runs()
      .filter((run) => run.taskId === workId)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const latest = runs.at(-1);
    const workspaces = this.#deps.workspaces().filter((item) => item.taskId === workId);
    const latestWorkspace = latest
      ? workspaces.find((item) => item.id === latest.workspaceId)
      : undefined;
    const reviews = this.#deps
      .reviews()
      .filter((item) => item.taskId === workId)
      .sort((a, b) => (a.decidedAt ?? "").localeCompare(b.decidedAt ?? ""));
    const latestReview = latest ? reviews.find((item) => item.runId === latest.id) : reviews.at(-1);
    const requests = this.#deps
      .inbox()
      .filter(
        (item) =>
          item.kind !== "report" &&
          (item.taskId === workId || runs.some((run) => run.id === item.runId)),
      );
    const timelines = new Map(runs.map((run) => [run.id, this.#deps.history(run.id)]));
    const input = latest
      ? executionView(await this.#deps.executionInput(latest.id))
      : executionView({
          status: "unrecorded",
          recordedBasis: null,
          currentBasis: null,
          stale: null,
          components: null,
          recordedComponents: null,
        });
    const materialVersions = await this.#deps.materialVersions(materials);
    const currentTargetCommit = latestReview?.version
      ? await this.#deps.targetRevision?.(latestReview.version.targetBranch)
      : null;
    const candidateRelation =
      latestReview?.decision === "merged" ? ("contains" as const) : ("equal" as const);
    const candidateAnchor =
      candidateRelation === "contains"
        ? (latestReview?.mergedCommit ?? null)
        : (latestReview?.version?.targetCommit ?? null);
    const candidateContained =
      candidateRelation === "contains" && candidateAnchor && currentTargetCommit
        ? await this.#deps.targetContains?.(candidateAnchor, currentTargetCommit)
        : null;
    const candidateTarget = latestReview?.version
      ? {
          targetBranch: latestReview.version.targetBranch,
          relation: candidateRelation,
          recordedCommit: candidateAnchor,
          currentCommit: currentTargetCommit ?? null,
          stale:
            candidateRelation === "contains"
              ? candidateContained === undefined || candidateContained === null
                ? null
                : !candidateContained
              : currentTargetCommit === undefined || currentTargetCommit === null
                ? null
                : currentTargetCommit !== candidateAnchor,
          evidenceId: `review:${latestReview.runId}`,
        }
      : null;
    const linkedConversations = conversations.filter((view) => view.conversation.workId === workId);
    const conversationIds = new Set(linkedConversations.map((view) => view.conversation.id));
    const conversationInputs = (await this.#deps.conversationInputs?.(conversationIds)) ?? [];
    const linkedResults = results.filter((view) => conversationIds.has(view.result.conversationId));
    const workChecks = (work.result?.checks ?? []).map((check, index) => ({
      id: `${work.id}:${index}`,
      source: "work_result" as const,
      runId: null,
      command: check.name,
      status: checkStatus(check.status),
      revision: evidenceRevision(check),
      evidenceId: `work-result-check:${work.id}:${index}`,
    }));
    const evidence: SupervisionEvidence[] = [];
    const push = (item: SupervisionEvidence) => evidence.push(item);
    push({
      id: `work:${work.id}`,
      kind: "work",
      revision: work.inputRevision ?? materials.revision,
      title: work.title,
      at: work.updatedAt,
      link: { kind: "work", id: work.id },
    });
    if (work.result)
      push({
        id: `result:work:${work.id}`,
        kind: "result",
        revision: evidenceRevision(work.result),
        title: work.result.summary || work.title,
        status: workChecks.length
          ? workChecks.some((check) => check.status === "failed")
            ? "failed"
            : workChecks.some((check) => check.status === "pending")
              ? "pending"
              : "passed"
          : "recorded",
        link: { kind: "work", id: work.id },
      });
    for (const check of workChecks)
      push({
        id: check.evidenceId,
        kind: "check",
        revision: check.revision,
        title: check.command,
        status: check.status,
        link: { kind: "work", id: work.id },
      });
    for (const dependency of work.dependencies ?? [])
      push({
        id: `dependency:${dependency.id}`,
        kind: "dependency",
        revision: dependency.revision,
        title: dependency.title,
        link: { kind: "work", id: dependency.id },
      });
    for (const run of runs) {
      const writebacks = (timelines.get(run.id) ?? [])
        .filter(
          (event): event is Extract<TimelineEvent, { kind: "message" }> =>
            event.kind === "message" &&
            (event.writebackSource === "mcp" || event.writebackSource === "fallback"),
        )
        .map((event) => ({
          role: event.role,
          text: event.text,
          writebackSource: event.writebackSource,
        }));
      push({
        id: `run:${run.id}`,
        kind: "run",
        revision: evidenceRevision({
          outcome: run.outcome,
          summary: run.summary,
          changedFiles: run.changedFiles,
          workspaceId: run.workspaceId,
          model: run.model,
          effort: run.effort,
          endedAt: run.endedAt,
          ...(writebacks.length ? { writebacks } : {}),
        }),
        title: runTitle(run, project.language),
        at: run.endedAt ?? run.startedAt,
        link: { kind: "run", id: run.id, workId },
      });
    }
    for (const workspace of workspaces)
      push({
        id: `workspace:${workspace.id}`,
        kind: "workspace",
        revision: evidenceRevision(workspace),
        title: workspace.branch ?? workspace.path,
        link: { kind: "workspace", id: workspace.id, workId },
      });
    for (const review of reviews) {
      const at = review.decidedAt ?? review.version?.checkedAt;
      push({
        id: `review:${review.runId}`,
        kind: "review",
        revision: evidenceRevision(review),
        title: project.language === "zh" ? "候选变更与检查" : "Candidate changes and checks",
        status: review.decision,
        ...(at ? { at } : {}),
        link: { kind: "review", id: review.runId, workId },
      });
      review.checks.forEach((check, index) =>
        push({
          id: `check:${review.runId}:${index}`,
          kind: "check",
          revision: evidenceRevision(check),
          title: check.command,
          status: check.exitCode === 0 ? "passed" : "failed",
          link: { kind: "review", id: review.runId, workId },
        }),
      );
    }
    for (const request of requests)
      push({
        id: `request:${request.id}`,
        kind: "request",
        revision: evidenceRevision(request),
        title: request.title,
        status: request.kind,
        at: request.createdAt,
        link: { kind: "inbox", id: request.id, workId },
      });
    for (const view of linkedConversations)
      push({
        id: `conversation:${view.conversation.id}`,
        kind: "conversation",
        revision: view.revision,
        title: view.conversation.title,
        at: view.conversation.updatedAt,
        link: { kind: "conversation", id: view.conversation.id },
      });
    for (const turn of conversationInputs)
      push({
        id: `conversation-input:${turn.id}`,
        kind: "conversation",
        revision: turn.questionRevision,
        title: turn.text.slice(0, 120),
        at: turn.createdAt,
        link: { kind: "conversation", id: turn.conversationId },
      });
    for (const view of linkedResults)
      push({
        id: `result:${view.result.id}`,
        kind: "result",
        revision: view.current?.revision ?? view.result.generatedRevision,
        title: view.generated.title,
        status: "published",
        at: view.result.createdAt,
        link: {
          kind: "result",
          id: view.result.id,
          conversationId: view.result.conversationId,
          refId: view.result.ref.id,
          ...(view.current?.path ? { path: view.current.path } : {}),
        },
      });
    for (const version of materialVersions)
      push({
        id: `content:${version.ref.kind}:${version.ref.id}`,
        kind: "content",
        revision: version.revision,
        title: version.title,
        status: "current",
        link: {
          kind: "content",
          id: version.ref.id,
          contentKind: version.ref.kind,
          ...(version.path ? { path: version.path } : {}),
        },
      });
    for (const adoption of materials.adoptions) {
      const current = materialVersions.find(
        (version) => version.ref.kind === adoption.ref.kind && version.ref.id === adoption.ref.id,
      );
      push({
        id: `adoption:${adoption.ref.kind}:${adoption.ref.id}`,
        kind: "content",
        revision: adoption.revision,
        title: adoption.title,
        status: "adopted",
        at: adoption.adoptedAt,
        link: {
          kind: "content",
          id: adoption.ref.id,
          contentKind: adoption.ref.kind,
          ...(current?.path ? { path: current.path } : {}),
        },
      });
    }
    for (const material of input.materials)
      if (!evidence.some((item) => item.id === `execution-material:${material.id}`))
        push({
          id: `execution-material:${material.id}`,
          kind: "content",
          revision: material.revision,
          title: material.id,
          link: { kind: "content", id: material.id, contentKind: "execution-input" },
        });
    for (const scope of input.scopes)
      push({
        id: `execution-scope:${scope.id}`,
        kind: "dependency",
        revision: scope.revision,
        title: scope.id,
        link: { kind: "work", id: scope.id },
      });
    const dedupedEvidence = [...new Map(evidence.map((item) => [item.id, item])).values()].sort(
      (a, b) => a.id.localeCompare(b.id),
    );
    const dependencyViews = (work.dependencies ?? []).map((dependency) => ({
      ...dependency,
      evidenceId: `dependency:${dependency.id}`,
    }));
    const checks = (latestReview?.checks ?? []).map((check, index) => ({
      id: `${latestReview!.runId}:${index}`,
      source: "review" as const,
      runId: latestReview!.runId,
      command: check.command,
      status: check.exitCode === 0 ? ("passed" as const) : ("failed" as const),
      revision: evidenceRevision(check),
      evidenceId: `check:${latestReview!.runId}:${index}`,
    }));
    const requestViews = requests.map((request) => ({
      id: request.id,
      kind: request.kind as "question" | "proposal" | "conflict" | "assign",
      title: request.title,
      revision: evidenceRevision(request),
      evidenceId: `request:${request.id}`,
    }));
    const allChecks = [...workChecks, ...checks];
    const now = this.#deps.now?.() ?? new Date();
    const events = latest ? (timelines.get(latest.id) ?? []) : [];
    const state = supervisionState(
      latest,
      latestWorkspace,
      latestReview,
      requests,
      events,
      input,
      candidateTarget?.stale === true,
      now,
      this.#deps.quietAfterMs ?? 10 * 60_000,
    );
    const recordedCosts = [...timelines.values()]
      .flat()
      .flatMap((event) =>
        event.kind === "usage" && event.costUsd !== undefined ? [event.costUsd] : [],
      );
    const completed = dedupedEvidence
      .filter(
        (item) =>
          (item.kind === "result" &&
            (!item.id.startsWith("result:work:") ||
              item.status === "passed" ||
              item.status === "recorded")) ||
          item.kind === "conclusion" ||
          (item.kind === "review" && item.status === "merged") ||
          item.status === "adopted" ||
          (item.kind === "check" &&
            allChecks.some((check) => check.evidenceId === item.id && check.status === "passed")),
      )
      .map((item) => item.id);
    const remaining = [
      ...dependencyViews.filter((item) => !item.fulfilled).map((item) => item.evidenceId),
      ...allChecks.filter((item) => item.status !== "passed").map((item) => item.evidenceId),
      ...requestViews.map((item) => item.evidenceId),
      ...(latest && ["setup", "running", "quiet"].includes(state) ? [`run:${latest.id}`] : []),
      ...(latestReview &&
      (latestReview.decision === "pending" || latestReview.decision === "rejected")
        ? [`review:${latestReview.runId}`]
        : []),
      ...(latest && state === "done" && !latestReview ? [`run:${latest.id}`] : []),
      ...(state === "stale" ? [`work:${workId}`] : []),
      ...(["failed", "stopped", "cancelled"].includes(state) && latest ? [`run:${latest.id}`] : []),
    ];
    const candidateRevision = latestReview
      ? evidenceRevision({
          review: latestReview,
          ...(candidateRelation === "contains"
            ? { contains: candidateContained ?? null }
            : { currentTargetCommit }),
        })
      : null;
    const latestRun = latest
      ? {
          id: latest.id,
          outcome: latest.outcome,
          agentId: latest.agentId,
          workspaceId: latest.workspaceId,
          startedAt: latest.startedAt,
          endedAt: latest.endedAt,
          lastActivityAt: latest.lastActivity,
          summary: latest.summary,
          evidenceId: `run:${latest.id}`,
        }
      : null;
    const bare: Omit<SupervisionSnapshot, "digest"> = {
      version: 1,
      workId,
      workRevision: work.inputRevision ?? materials.revision,
      workStatus: work.workState ?? work.status,
      workResultRevision: work.result ? evidenceRevision(work.result) : null,
      state,
      observedAt: now.toISOString(),
      progressPercent: null,
      recordedCostUsd: recordedCosts.length === 1 ? recordedCosts[0]! : null,
      latestRun,
      executionInput: input,
      checkConfigurationRevision:
        input.checksRevision ??
        revision({
          checks: project.checks,
          baseBranch: project.baseBranch ?? "",
          mergeStrategy: project.mergeStrategy ?? "merge",
        }),
      candidateRevision,
      candidateTarget,
      dependencies: dependencyViews,
      workChecks,
      checks,
      requests: requestViews,
      evidence: dedupedEvidence,
      handoff: {
        workspaceId: latestWorkspace?.id ?? null,
        branch: latestWorkspace?.branch ?? null,
        path: latestWorkspace?.path ?? null,
        candidateCommit: latestReview?.version?.candidateCommit ?? null,
        completedEvidenceIds: completed,
        remainingEvidenceIds: [...new Set(remaining)],
        questionEvidenceIds: requestViews
          .filter((item) => item.kind === "question")
          .map((item) => item.evidenceId),
        continueAt: latest ? { kind: "run", id: latest.id, workId } : { kind: "work", id: workId },
      },
    };
    return { ...bare, digest: revision(meaningful(bare)) };
  }
}
