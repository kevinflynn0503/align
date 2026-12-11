export type SupervisionState =
  | "not_started"
  | "setup"
  | "running"
  | "quiet"
  | "waiting_human"
  | "failed"
  | "stopped"
  | "cancelled"
  | "done"
  | "review"
  | "stale";

export type ExecutionInputStatus = "unrecorded" | "unavailable" | "current" | "stale";

export interface ExecutionInputComponentRevision {
  readonly id: string;
  readonly revision: string;
  readonly fulfilled?: boolean;
}

export interface SupervisionExecutionInput {
  readonly status: ExecutionInputStatus;
  readonly recordedBasis: string | null;
  readonly currentBasis: string | null;
  readonly stale: boolean | null;
  readonly workRevision: string | null;
  readonly recordedWorkRevision: string | null;
  readonly dependencies: readonly ExecutionInputComponentRevision[];
  readonly recordedDependencies: readonly ExecutionInputComponentRevision[];
  readonly checksRevision: string | null;
  readonly recordedChecksRevision: string | null;
  readonly materials: readonly ExecutionInputComponentRevision[];
  readonly recordedMaterials: readonly ExecutionInputComponentRevision[];
  readonly scopes: readonly ExecutionInputComponentRevision[];
  readonly recordedScopes: readonly ExecutionInputComponentRevision[];
  readonly reason?: string;
}

export type SupervisionEvidenceLink =
  | { readonly kind: "work"; readonly id: string }
  | { readonly kind: "run"; readonly id: string; readonly workId: string }
  | { readonly kind: "review"; readonly id: string; readonly workId: string }
  | { readonly kind: "workspace"; readonly id: string; readonly workId: string }
  | { readonly kind: "inbox"; readonly id: string; readonly workId: string }
  | { readonly kind: "conversation"; readonly id: string }
  | {
      readonly kind: "result";
      readonly id: string;
      readonly conversationId: string;
      readonly refId: string;
      readonly path?: string;
    }
  | { readonly kind: "conclusion"; readonly id: string; readonly workId: string }
  | {
      readonly kind: "content";
      readonly id: string;
      readonly contentKind: string;
      readonly path?: string;
    };

export interface SupervisionEvidence {
  readonly id: string;
  readonly kind:
    | "work"
    | "dependency"
    | "run"
    | "workspace"
    | "review"
    | "check"
    | "request"
    | "conversation"
    | "result"
    | "conclusion"
    | "content";
  readonly revision: string;
  readonly title: string;
  readonly status?: string;
  readonly at?: string;
  readonly link: SupervisionEvidenceLink;
}

export interface SupervisionDependency {
  readonly id: string;
  readonly title: string;
  readonly state: string;
  readonly fulfilled: boolean;
  readonly revision: string;
  readonly evidenceId: string;
}

export interface SupervisionCheck {
  readonly id: string;
  readonly source: "review" | "work_result";
  readonly runId: string | null;
  readonly command: string;
  readonly status: "passed" | "failed" | "pending";
  readonly revision: string;
  readonly evidenceId: string;
}

export interface SupervisionRequest {
  readonly id: string;
  readonly kind: "question" | "proposal" | "conflict" | "assign";
  readonly title: string;
  readonly revision: string;
  readonly evidenceId: string;
}

export interface SupervisionRun {
  readonly id: string;
  readonly outcome: string;
  readonly agentId: string;
  readonly workspaceId: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly lastActivityAt: string;
  readonly summary: string | null;
  readonly evidenceId: string;
}

export interface SupervisionCandidateTarget {
  readonly targetBranch: string;
  readonly relation: "equal" | "contains";
  readonly recordedCommit: string | null;
  readonly currentCommit: string | null;
  readonly stale: boolean | null;
  readonly evidenceId: string;
}

export interface SupervisionHandoff {
  readonly workspaceId: string | null;
  readonly branch: string | null;
  readonly path: string | null;
  readonly candidateCommit: string | null;
  readonly completedEvidenceIds: readonly string[];
  readonly remainingEvidenceIds: readonly string[];
  readonly questionEvidenceIds: readonly string[];
  readonly continueAt: SupervisionEvidenceLink;
}

export interface SupervisionSnapshot {
  readonly version: 1;
  readonly workId: string;
  readonly workRevision: string;
  readonly workStatus: string;
  readonly workResultRevision: string | null;
  readonly state: SupervisionState;
  readonly digest: string;
  readonly observedAt: string;
  readonly progressPercent: number | null;
  readonly recordedCostUsd: number | null;
  readonly latestRun: SupervisionRun | null;
  readonly executionInput: SupervisionExecutionInput;
  readonly checkConfigurationRevision: string;
  readonly candidateRevision: string | null;
  readonly candidateTarget: SupervisionCandidateTarget | null;
  readonly dependencies: readonly SupervisionDependency[];
  readonly workChecks: readonly SupervisionCheck[];
  readonly checks: readonly SupervisionCheck[];
  readonly requests: readonly SupervisionRequest[];
  readonly evidence: readonly SupervisionEvidence[];
  readonly handoff: SupervisionHandoff;
}

export interface SupervisionChange {
  readonly kind:
    | "status"
    | "work"
    | "work_status"
    | "work_result"
    | "dependency"
    | "checks"
    | "material"
    | "scope"
    | "candidate"
    | "fact";
  readonly id: string;
  readonly beforeRevision: string | null;
  readonly afterRevision: string | null;
  readonly evidenceIds: readonly string[];
}

export interface SupervisionUpdate {
  readonly previousDigest: string | null;
  readonly digest: string;
  readonly changes: readonly SupervisionChange[];
}

/** Current readback plus the difference from the last successfully delivered supervision turn. */
export interface SupervisionReadback {
  readonly snapshot: SupervisionSnapshot;
  readonly pendingUpdate: SupervisionUpdate | null;
  readonly lastDeliveredUpdate: SupervisionUpdate | null;
}
