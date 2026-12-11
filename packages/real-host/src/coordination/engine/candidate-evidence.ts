import type { Review } from "@align/contracts";
import { isDeepStrictEqual } from "node:util";
import { ImmutableFiles } from "../../work/immutable-files.js";
import type { RunStore } from "../../work/run-store.js";
import { checkedReviewBinding } from "./checked-candidate.js";

/** Frozen evidence for reading; current RunStore/Git facts still authorize every action. */
export interface CandidateEvidence {
  readonly schema: 1;
  readonly binding: string;
  readonly runId: string;
  readonly taskId: string;
  readonly version: NonNullable<Review["version"]>;
  readonly checks: Review["checks"];
  readonly files: Review["files"];
}

function pathFor(binding: string) {
  if (!/^[a-f0-9]{64}$/.test(binding)) throw new Error("INVALID_CANDIDATE_EVIDENCE");
  return `candidate-evidence/${binding}.json`;
}

export async function readCandidateEvidence(
  store: RunStore,
  binding: string,
): Promise<CandidateEvidence | null> {
  const saved = await new ImmutableFiles(store.dir).read(pathFor(binding));
  if (saved === null) return null;
  const value = JSON.parse(saved) as CandidateEvidence;
  if (
    !value ||
    value.schema !== 1 ||
    value.binding !== binding ||
    typeof value.runId !== "string" ||
    typeof value.taskId !== "string" ||
    !Array.isArray(value.files) ||
    !Array.isArray(value.checks) ||
    !value.files.every(
      (file) =>
        file &&
        typeof file.path === "string" &&
        typeof file.patch === "string" &&
        Number.isFinite(file.additions) &&
        Number.isFinite(file.deletions),
    ) ||
    !value.checks.every(
      (check) =>
        check &&
        typeof check.command === "string" &&
        typeof check.tail === "string" &&
        Number.isFinite(check.exitCode),
    ) ||
    checkedReviewBinding(value) !== binding
  )
    throw new Error("INVALID_CANDIDATE_EVIDENCE");
  return value;
}

/** Runtime history is outside the repository and survives checkout/Run cleanup. */
export async function preserveCandidateEvidence(
  store: RunStore,
  review: Review,
): Promise<CandidateEvidence> {
  const binding = checkedReviewBinding(review);
  const value: CandidateEvidence = {
    schema: 1,
    binding,
    runId: review.runId,
    taskId: review.taskId,
    version: review.version!,
    checks: review.checks,
    files: review.files,
  };
  await new ImmutableFiles(store.dir).create(pathFor(binding), JSON.stringify(value));
  const readback = await readCandidateEvidence(store, binding);
  if (!isDeepStrictEqual(readback, value)) throw new Error("CANDIDATE_EVIDENCE_CONFLICT");
  return readback!;
}
