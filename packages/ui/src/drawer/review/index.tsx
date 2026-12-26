import type { Review } from "@align/contracts";
import { useState } from "react";
import { IconRefresh } from "@tabler/icons-react";

import { DiffView } from "../../components/diff/view.js";
import type { Task } from "../../data/model.js";

import { ReviewBar } from "./actions.js";
import { ReviewChecks } from "./checks.js";
import { blockingReason, ReviewVerdicts } from "./verdicts.js";
import { useReviewVerification } from "../../store.js";
import { Button } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { CandidatePreview } from "./candidate-preview.js";

/** The candidate change: whether the checks passed, what the patch says, and the decision. */
export function ReviewPane({
  t,
  review,
  readOnly = false,
}: {
  t: Task;
  review: Review;
  readOnly?: boolean;
}) {
  const verification = useReviewVerification(review.runId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const version = review.version;
  const origin = verification.workspace?.origin;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6 pt-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-text-3">
          {version && (
            <>
              <span className="min-w-0 truncate" title={version.candidateCommit}>
                {msg("受检提交")} <code>{version.candidateCommit.slice(0, 8)}</code>
              </span>
              <span className="min-w-0 truncate" title={version.targetCommit}>
                {msg("目标")} {version.targetBranch} ·{" "}
                <code>{version.targetCommit.slice(0, 8)}</code>
              </span>
            </>
          )}
          {review.mergedCommit && (
            <span className="min-w-0 truncate" title={review.mergedCommit}>
              {msg("实际合入")} <code>{review.mergedCommit.slice(0, 8)}</code>
            </span>
          )}
          <span className="min-w-2 flex-1" />
          {!readOnly && <CandidatePreview review={review} />}
          {!readOnly && review.decision === "pending" && verification.available && (
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              leftSection={<IconRefresh size={14} />}
              onClick={() => {
                setBusy(true);
                setError(null);
                void verification
                  .recheck()
                  .catch((e) => setError(e instanceof Error ? e.message : String(e)))
                  .finally(() => setBusy(false));
              }}
            >
              {msg("重新检查")}
            </Button>
          )}
        </div>
        {origin && (
          <div className="text-xs text-text-3">
            <p className="min-w-0 truncate">
              {msg("起点")} {origin.ref} ·{" "}
              <code>{verification.workspace?.baseCommit.slice(0, 8)}</code>
            </p>
            {origin.uncommittedPaths.length > 0 && (
              <details className="mt-2">
                <summary>
                  {origin.included
                    ? msg("包含派发前已有的未提交修改")
                    : msg("原目录的未提交修改没有带入此工作区")}
                </summary>
                <ul className="mt-2 space-y-1">
                  {origin.uncommittedPaths.map((path) => (
                    <li key={path} className="min-w-0 truncate font-mono" title={path}>
                      {path}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-red">
            {error}
          </p>
        )}
        {review.cleanupError && (
          <p role="alert" className="text-xs text-text-2">
            {msg("代码已合并，清理尚未完成。")} {review.cleanupError}
          </p>
        )}
        <ReviewVerdicts verdicts={review.verdicts} />
        <ReviewChecks checks={review.checks} />
        <DiffView files={review.files} />
      </div>
      {!readOnly && (
        <ReviewBar
          t={t}
          decided={review.decision !== "pending"}
          {...(review.decision === "rejected" && review.rejectDelivery
            ? { delivery: review.rejectDelivery }
            : {})}
          checking={busy}
          suggestedReason={blockingReason(review.verdicts)}
        />
      )}
    </div>
  );
}
