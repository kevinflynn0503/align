import type { WorkAssignee } from "./assignment.js";

export interface BoardTransition {
  readonly from: WorkAssignee | null;
  readonly to: WorkAssignee | null;
  readonly parentTaskId: string | null;
}

export type BoardScopeType = "project" | "channel" | "task";

export type BoardEntryKind =
  "progress" | "decision" | "blocker" | "handoff" | "digest" | "completed";

export interface BoardEntry {
  readonly id: string;
  readonly seq: number;
  /** Immutable ownership at write time. Never infer historical recipients from today's owner. */
  readonly transition?: BoardTransition;
  readonly scopeType: BoardScopeType;
  readonly scopeId: string;
  readonly kind: BoardEntryKind;
  readonly summary: string;
  readonly authorAgentId?: string | null;
  readonly authorRunId?: string | null;
  readonly taskId?: string | null;
  readonly refs: readonly string[];
  readonly createdAt: string;
}

export interface BoardPostInput {
  readonly scopeType: BoardScopeType;
  readonly scopeId: string;
  readonly kind: Exclude<BoardEntryKind, "completed">;
  readonly summary: string;
  readonly authorAgentId?: string | null;
  readonly authorRunId?: string | null;
  readonly taskId?: string | null;
  readonly refs?: readonly string[];
}

export interface BoardReadQuery {
  readonly excludeProgress?: boolean;
  readonly taskId?: string;
  readonly scopeType?: BoardScopeType;
  readonly scopeId?: string;
  readonly sinceSeq?: number;
  readonly limit?: number;
}

export interface BoardReadResult {
  readonly entries: readonly BoardEntry[];
  readonly latestSeq: number;
}

export interface BoardClaim {
  readonly id: string;
  readonly runId: string;
  readonly taskId?: string | null;
  readonly agentId?: string | null;
  readonly channelId?: string | null;
  readonly paths: readonly string[];
  readonly claimedAt: string;
  readonly expiresAt: string;
}

export interface BoardClaimInput {
  readonly runId: string;
  readonly taskId?: string | null;
  readonly agentId?: string | null;
  readonly channelId?: string | null;
  readonly paths: readonly string[];
  readonly ttlSec?: number;
}
