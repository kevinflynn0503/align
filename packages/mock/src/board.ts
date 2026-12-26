import type {
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardPostInput,
  BoardTaskChange,
  BoardTransition,
  BoardReadQuery,
  BoardReadResult,
} from "@align/contracts";

import { type Bus, type MockState, nextId, now } from "./state.js";

const DEFAULT_CLAIM_TTL_SEC = 1800;

function pruneExpiredClaims(state: MockState): void {
  const cutoff = Date.now();
  for (const [runId, claim] of state.boardClaims) {
    const expires = Date.parse(claim.expiresAt);
    if (!Number.isNaN(expires) && expires <= cutoff) state.boardClaims.delete(runId);
  }
}

export function readBoardEntries(state: MockState, query?: BoardReadQuery): BoardReadResult {
  let entries = state.boardEntries;
  if (query?.scopeType) entries = entries.filter((entry) => entry.scopeType === query.scopeType);
  if (query?.scopeId) entries = entries.filter((entry) => entry.scopeId === query.scopeId);
  if (query?.excludeProgress) entries = entries.filter((e) => e.kind !== "progress");
  if (query?.taskId)
    entries = entries.filter(
      (e) => (e.taskId ?? (e.scopeType === "task" ? e.scopeId : null)) === query.taskId,
    );
  if (typeof query?.sinceSeq === "number")
    entries = entries.filter((entry) => entry.seq > query.sinceSeq!);

  let truncatedForward = false;
  if (typeof query?.limit === "number" && query.limit > 0 && entries.length > query.limit) {
    if (typeof query.sinceSeq === "number") {
      entries = entries.slice(0, query.limit);
      truncatedForward = true;
    } else {
      entries = entries.slice(-query.limit);
    }
  }

  const latestSeq =
    truncatedForward && entries.length ? entries[entries.length - 1]!.seq : state.boardSeq;
  return {
    entries: structuredClone(entries),
    latestSeq,
  };
}

export function postBoardEntry(
  state: MockState,
  bus: Bus,
  input: BoardPostInput | BoardTaskChange["post"],
  snapshot?: BoardTransition,
): BoardEntry {
  if (!snapshot && input.kind === "completed") throw new Error("Invalid board kind");
  const scopeId = input.scopeId.trim();
  const summary = input.summary.trim();
  if (!scopeId) throw new Error("Board scopeId is required");
  if (!summary) throw new Error("Board summary is required");

  state.boardSeq += 1;
  const refs = [...new Set((input.refs ?? []).map((ref) => ref.trim()).filter(Boolean))];
  const entry: BoardEntry = {
    id: nextId("board"),
    seq: state.boardSeq,
    scopeType: input.scopeType,
    scopeId,
    kind: input.kind,
    ...(snapshot ? { transition: structuredClone(snapshot) } : {}),
    summary,
    ...(input.authorAgentId !== undefined ? { authorAgentId: input.authorAgentId } : {}),
    ...(input.authorRunId !== undefined ? { authorRunId: input.authorRunId } : {}),
    ...(input.taskId !== undefined ? { taskId: input.taskId } : {}),
    refs,
    createdAt: now(),
  };
  state.boardEntries.push(entry);
  bus.emit("board", [entry.id]);
  return structuredClone(entry);
}

export function listBoardClaims(state: MockState, channelId?: string): readonly BoardClaim[] {
  pruneExpiredClaims(state);
  const active = [...state.boardClaims.values()];
  const filtered = channelId ? active.filter((claim) => claim.channelId === channelId) : active;
  return structuredClone(filtered);
}

export function claimBoardPaths(state: MockState, bus: Bus, input: BoardClaimInput): BoardClaim {
  pruneExpiredClaims(state);
  const runId = input.runId.trim();
  if (!runId) throw new Error("Board claim runId is required");
  const paths = [...new Set(input.paths.map((path) => path.trim()).filter(Boolean))];
  if (!paths.length) throw new Error("Board claim paths are required");

  const ttlSec =
    typeof input.ttlSec === "number" && input.ttlSec > 0 ? input.ttlSec : DEFAULT_CLAIM_TTL_SEC;
  const existing = state.boardClaims.get(runId);
  const claimedAt = now();
  const claim: BoardClaim = {
    id: existing?.id ?? nextId("claim"),
    runId,
    ...(input.taskId !== undefined ? { taskId: input.taskId } : {}),
    ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
    ...(input.channelId !== undefined ? { channelId: input.channelId } : {}),
    paths,
    claimedAt,
    expiresAt: new Date(Date.now() + ttlSec * 1000).toISOString(),
  };
  state.boardClaims.set(runId, claim);
  bus.emit("board", [claim.id]);
  return structuredClone(claim);
}

export function releaseBoardClaim(state: MockState, bus: Bus, runId: string): void {
  const existing = state.boardClaims.get(runId);
  if (!existing) return;
  state.boardClaims.delete(runId);
  bus.emit("board", [existing.id]);
}
