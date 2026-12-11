import type { Review } from "@align/contracts";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { isAncestor, revision, treeRevision } from "../../workspace/git.js";
import type { EngineDeps } from "./deps.js";

interface CandidateIdentity {
  readonly runId: string;
}
export type CheckedCandidateInput = CandidateIdentity &
  (
    | {
        readonly expectedBinding: string;
      }
    | {
        readonly expectedVersion: NonNullable<Review["version"]>;
        readonly expectedChecks: Review["checks"];
      }
  );

/** One opaque binding to the version and checks actually shown to the reviewer. */
export function checkedReviewBinding(
  review: Pick<Review, "runId" | "taskId" | "version" | "checks" | "files">,
): string {
  if (!review.version) throw new Error("DESIGN_COMPARISON_CANDIDATE_UNAVAILABLE");
  const { candidateCommit, candidateTree, candidateState, targetBranch, targetCommit, checkedAt } =
    review.version;
  return createHash("sha256")
    .update(
      JSON.stringify({
        runId: review.runId,
        taskId: review.taskId,
        version: {
          candidateCommit,
          candidateTree,
          candidateState,
          targetBranch,
          targetCommit,
          checkedAt,
        },
        checks: review.checks.map(({ command, exitCode, tail }) => ({ command, exitCode, tail })),
        files: review.files.map(({ path, additions, deletions, patch }) => ({
          path,
          additions,
          deletions,
          patch,
        })),
      }),
    )
    .digest("hex");
}

/** A comparison's displayed checks and candidate must still be the accepted review. */
type CandidateReadDeps = Pick<EngineDeps, "store" | "project">;

export function expectedReview(deps: CandidateReadDeps, input: CheckedCandidateInput): Review {
  const review = deps.store.reviews.get(input.runId);
  if (
    !review ||
    ("expectedBinding" in input
      ? !review.version || checkedReviewBinding(review) !== input.expectedBinding
      : !isDeepStrictEqual(review.version, input.expectedVersion) ||
        !isDeepStrictEqual(review.checks, input.expectedChecks))
  )
    throw new Error("DESIGN_COMPARISON_CANDIDATE_CHANGED");
  return review;
}

/** Read back an accepted merge even after its checkout has been cleaned. No second Git write. */
export async function readMergedCandidate(deps: CandidateReadDeps, input: CheckedCandidateInput) {
  const review = expectedReview(deps, input);
  if (review.decision !== "merged") return null;
  const version = review.version!;
  const root = deps.project().repoRoot;
  if (
    !review.mergedCommit ||
    review.checks.some((check) => check.exitCode !== 0) ||
    (await treeRevision(root, review.mergedCommit)) !== version.candidateTree ||
    !(await isAncestor(
      root,
      review.mergedCommit,
      await revision(root, `refs/heads/${version.targetBranch}`),
    ))
  )
    throw new Error("DESIGN_COMPARISON_MERGE_UNAVAILABLE");
  // Git reads yield; a concurrent replacement of the Review cannot become this receipt.
  const current = expectedReview(deps, input);
  if (current.decision !== "merged" || current.mergedCommit !== review.mergedCommit)
    throw new Error("DESIGN_COMPARISON_CANDIDATE_CHANGED");
  return current;
}
