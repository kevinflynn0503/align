export type BoardScopeType = "project" | "channel" | "task";

export type BoardEntryKind = "progress" | "decision" | "blocker" | "handoff" | "digest";

export interface BoardEntry {
  readonly id: string;
  readonly seq: number;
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
  readonly kind: BoardEntryKind;
  readonly summary: string;
  readonly authorAgentId?: string | null;
  readonly authorRunId?: string | null;
  readonly taskId?: string | null;
  readonly refs?: readonly string[];
}

export interface BoardReadQuery {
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
