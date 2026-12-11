import type { Review, ReviewFinding, ReviewVerdict } from "@align/contracts";
import { areaChain } from "@align/contracts";

import type { EngineDeps } from "./deps.js";

const now = () => new Date().toISOString();

export interface VerdictInput {
  readonly agentId: string;
  /** The reviewer's own Run. */
  readonly runId: string;
  readonly verdict: ReviewVerdict["verdict"];
  readonly summary: string;
  readonly findings: readonly ReviewFinding[];
}

/** The candidate of `taskId` still waiting for a decision, the newest when a task has several. */
function pendingReview(deps: Pick<EngineDeps, "store">, taskId: string): Review | undefined {
  return [...deps.store.reviews.values()]
    .filter((r) => r.taskId === taskId && r.decision === "pending")
    .sort((a, b) => (b.version?.checkedAt ?? "").localeCompare(a.version?.checkedAt ?? ""))[0];
}

/**
 * `review.verdict`: an independent reviewer's judgement is kept on the candidate
 * it judged, where the review page shows it beside the diff and the checks, and
 * a line goes onto that Run's timeline. It decides nothing by itself: a person
 * still merges or sends back (unless the channel's adversarial gate asks for a
 * pass, see `reviewGateRefusal`).
 */
export async function recordVerdict(
  deps: Pick<EngineDeps, "store">,
  taskId: string,
  input: VerdictInput,
): Promise<{ candidateRunId: string }> {
  const review = pendingReview(deps, taskId);
  if (!review) throw new Error("NO_PENDING_CANDIDATE");
  const verdict: ReviewVerdict = { ...input, at: now() };
  deps.store.reviews.set(review.runId, {
    ...review,
    verdicts: [...(review.verdicts ?? []), verdict],
  });
  deps.store.emit("reviews", [review.runId]);
  const blocking = input.findings.filter((f) => f.severity === "blocking").length;
  deps.store.push(review.runId, {
    kind: "message",
    at: verdict.at,
    role: "system",
    text: `${input.verdict === "pass" ? "审查通过" : "审查要求修改"}${blocking ? `（${blocking} 项阻塞）` : ""}：${input.summary.slice(0, 300)}`,
  });
  return { candidateRunId: review.runId };
}

/**
 * Why a merge is refused by the review gate, or null. Only a channel that turned
 * `adversarialGate` on is held to a reviewer's verdict: when a reviewer has spoken
 * and the last word is "changes requested", the candidate does not land until it is
 * sent back and redone. Without a gate the verdict is advice the person sees.
 */
export async function reviewGateRefusal(
  deps: Pick<EngineDeps, "areas" | "tasks">,
  review: Review,
): Promise<string | null> {
  const last = review.verdicts?.at(-1);
  if (!last || last.verdict === "pass") return null;
  const task = (await deps.tasks()).find((t) => t.id === review.taskId);
  if (!task) return null;
  const gate = areaChain(await deps.areas(), task.areaId)
    .reverse()
    .find((area) => area.policy?.adversarialGate !== undefined)?.policy?.adversarialGate;
  return gate === true ? "REVIEW_GATE_CHANGES_REQUESTED" : null;
}
