import type { Agent, Area, Run, Task, TreeProposal } from "./objects.js";
import type { TurnOptions } from "./host.js";

// Canonical-order pattern derived from Multica 00e24a8's packages/core/onboarding/step-order.ts.
// Align retains its own steps and Host receipt contract. Attribution: third_party/multica.
export const ONBOARDING_STEP_ORDER = [
  "welcome",
  "goal",
  "template",
  "runtime",
  "brief",
  "ready",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEP_ORDER)[number];
export interface OnboardingDraft {
  readonly step: OnboardingStep;
  readonly intro: boolean;
  readonly goal: string | null;
  readonly focus: string | null;
  readonly template: string | null;
  readonly runtimeSkipped: boolean;
  readonly briefText: string;
  readonly coordinatorAgentId: string | null;
  readonly runtimeId: string;
  readonly agentName: string;
  readonly model: string;
}
export interface OnboardingFlow {
  readonly skipped: boolean;
  readonly dismissed: boolean;
  /** Configuration/navigation only, never proof of CLI or business success. */
  readonly configurationCompleted: boolean;
}
export type OnboardingEvidenceSource = "native-cli" | "mock";
export interface OnboardingExecutionReceipt {
  readonly runId: string;
  readonly agentId: string;
  readonly source: OnboardingEvidenceSource;
  readonly outcome: Run["outcome"];
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly nativeSessionId: string | null;
  readonly responseText: string;
  readonly observedAt: string;
}
export interface OnboardingProposalDraftReceipt {
  readonly source: OnboardingEvidenceSource;
  readonly runId: string;
  readonly inboxItemId: string;
  readonly createdAt: string;
  readonly areaIds: readonly string[];
  readonly taskIds: readonly string[];
  readonly observedAt: string;
}
export interface OnboardingAcceptedWorkReceipt {
  readonly source: OnboardingEvidenceSource;
  readonly runId: string;
  readonly inboxItemId: string;
  readonly acceptedAt: string;
  readonly areas: readonly Pick<Area, "id" | "title">[];
  /** Accepted work exists; each Task's status remains an independent fact. */
  readonly tasks: readonly Pick<Task, "id" | "title" | "status">[];
  readonly observedAt: string;
}
/** Planning scope is part of the durable request identity, not a model option. */
export type OnboardingBootstrapIntent = "first_work" | "project_plan";
/** Interpret old callers/ledger rows without changing their persisted request meaning. */
export function onboardingBootstrapIntent(value: unknown): OnboardingBootstrapIntent {
  if (value === undefined) return "project_plan";
  if (value === "first_work" || value === "project_plan") return value;
  throw new Error("Invalid onboarding bootstrap intent");
}
/** A first-work candidate cannot overwrite owners or silently drop extra/ungrouped work. */
export function onboardingFirstWorkValid(
  proposal: TreeProposal,
  owners: readonly Pick<Area, "id">[],
): boolean {
  const known = new Set(owners.map((owner) => owner.id));
  const task = proposal.tasks[0];
  const newOwner = proposal.areas[0];
  return Boolean(
    proposal.tasks.length === 1 &&
    task?.title.trim() &&
    task.acceptance.trim() &&
    proposal.areas.length <= 1 &&
    (!newOwner ||
      (newOwner.id.trim() &&
        !known.has(newOwner.id) &&
        (newOwner.parentId === null || known.has(newOwner.parentId)))) &&
    (known.has(task.areaId) || task.areaId === newOwner?.id),
  );
}
export interface OnboardingBootstrapRequest {
  readonly intent: OnboardingBootstrapIntent;
  readonly requestId: string;
  readonly runId: string;
  readonly agentId: string;
  readonly brief: string;
  readonly options: TurnOptions;
  readonly allocatedAt: string;
  readonly startedAt: string | null;
  readonly phase: "allocated" | "started" | "terminal" | "launch_failed";
  readonly launchError: string | null;
  readonly execution: OnboardingExecutionReceipt | null;
}
export interface OnboardingState {
  readonly schemaVersion: 1;
  readonly repoRoot: string;
  readonly revision: number;
  readonly updatedAt: string;
  readonly draft: OnboardingDraft;
  readonly flow: OnboardingFlow;
  readonly requests: readonly OnboardingBootstrapRequest[];
  readonly firstExecution: OnboardingExecutionReceipt | null;
  readonly firstProposalDraft: OnboardingProposalDraftReceipt | null;
  readonly firstAcceptedWork: OnboardingAcceptedWorkReceipt | null;
}
export interface OnboardingView {
  readonly state: OnboardingState | null;
  /** CAS token of the original persisted bytes; null means the target is absent. */
  readonly revision: string | null;
}
export interface SaveOnboardingInput {
  readonly expectedRevision: string | null;
  readonly draft?: Partial<OnboardingDraft>;
  readonly flow?: Partial<OnboardingFlow>;
}
export interface LegacyOnboardingDraft {
  readonly intro: boolean;
  readonly goal: string | null;
  readonly focus: string | null;
  readonly template: string | null;
  readonly skipped: boolean;
  readonly briefText: string;
}
export interface ImportOnboardingInput {
  readonly sourceRepoRoot: string;
  readonly legacy: LegacyOnboardingDraft;
}
export interface ImportOnboardingResult {
  readonly view: OnboardingView;
  readonly imported: boolean;
}
export interface BootstrapOnboardingInput {
  /** Older callers and ledgers without an intent retain whole-project planning. */
  readonly intent?: OnboardingBootstrapIntent;
  readonly expectedRevision: string | null;
  readonly requestId: string;
  readonly agentId: string;
  readonly brief: string;
  readonly options?: TurnOptions;
}
export interface OnboardingRunEvidence {
  readonly source: OnboardingEvidenceSource;
  readonly run: Run | null;
  /** Both fields must come from this exact Run's persisted native-turn receipt. */
  readonly native: { readonly runId: string; readonly sessionId: string } | null;
  readonly response: { readonly runId: string; readonly text: string; readonly at: string } | null;
  readonly proposalDraft: {
    readonly runId: string;
    readonly inboxItemId: string;
    readonly createdAt: string;
    readonly areaIds: readonly string[];
    readonly taskIds: readonly string[];
  } | null;
}
export interface OnboardingAcceptanceInput {
  readonly runId: string;
  readonly inboxItemId: string;
  readonly areaIds: readonly string[];
  readonly taskIds: readonly string[];
}
/** Root verifies the exact consumed Inbox/Run link and re-reads the ids actually written. */
export type OnboardingAcceptedWorkEvidence = Omit<
  OnboardingAcceptedWorkReceipt,
  "observedAt" | "source"
>;
export type OnboardingCoordinator = Pick<Agent, "id" | "archived" | "role" | "runtime" | "model">;

export function createOnboardingState(repoRoot: string, at: string): OnboardingState {
  return {
    schemaVersion: 1,
    repoRoot,
    revision: 0,
    updatedAt: at,
    draft: {
      step: "welcome",
      intro: true,
      goal: null,
      focus: null,
      template: null,
      runtimeSkipped: false,
      briefText: "",
      coordinatorAgentId: null,
      runtimeId: "",
      agentName: "",
      model: "",
    },
    flow: { skipped: false, dismissed: false, configurationCompleted: false },
    requests: [],
    firstExecution: null,
    firstProposalDraft: null,
    firstAcceptedWork: null,
  };
}

/** Success of a native execution; configuration, Mock and Work acceptance are separate. */
export function onboardingExecutionVerified(
  receipt: OnboardingExecutionReceipt | null | undefined,
): boolean {
  return Boolean(
    receipt &&
    receipt.source === "native-cli" &&
    receipt.outcome === "done" &&
    receipt.endedAt &&
    Number.isFinite(Date.parse(receipt.endedAt)) &&
    receipt.nativeSessionId?.trim() &&
    receipt.responseText.trim(),
  );
}
