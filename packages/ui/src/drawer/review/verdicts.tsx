import type { ReviewFinding, ReviewVerdict } from "@align/contracts";
import { IconCheck, IconMessageExclamation } from "@tabler/icons-react";

import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";

/*
 * What an independent reviewer concluded about this candidate, shown beside the
 * checks and the diff. It is advice with evidence: the person still decides.
 */

const SEVERITY_TONE: Record<ReviewFinding["severity"], string> = {
  blocking: "bg-red/15 text-red",
  major: "bg-amber/15 text-amber",
  minor: "bg-hover text-text-3",
};
const severityLabel = (severity: ReviewFinding["severity"]) =>
  severity === "blocking" ? msg("阻塞") : severity === "major" ? msg("重要") : msg("次要");

/** The words a rejection can start from: what the reviewer says must change before this lands. */
export function blockingReason(verdicts: readonly ReviewVerdict[] | undefined): string {
  const last = verdicts?.at(-1);
  if (!last || last.verdict === "pass") return "";
  return last.findings
    .filter((f) => f.severity === "blocking")
    .map((f) => (f.path ? `${f.path}: ${f.text}` : f.text))
    .join("；");
}

export function ReviewVerdicts({ verdicts }: { verdicts: readonly ReviewVerdict[] | undefined }) {
  const s = useStore();
  const last = verdicts?.at(-1);
  if (!last) return null;
  const passed = last.verdict === "pass";
  const reviewer = s.agents.find((a) => a.id === last.agentId)?.name;
  return (
    <section aria-label={msg("审查结论")} className="flex flex-col gap-2 rounded-lg bg-block p-3">
      <div className="flex min-w-0 items-center gap-2 text-[12.5px]">
        <span
          className={cn(
            "grid size-4 shrink-0 place-items-center rounded-full",
            passed ? "bg-green/15 text-green" : "bg-red/15 text-red",
          )}
        >
          {passed ? <IconCheck size={11} stroke={2.6} /> : <IconMessageExclamation size={11} />}
        </span>
        <span className={cn("shrink-0 whitespace-nowrap", passed ? "text-green" : "text-red")}>
          {passed ? msg("审查通过") : msg("审查要求修改")}
        </span>
        {reviewer && <span className="min-w-0 truncate text-text-3">{reviewer}</span>}
      </div>
      <p className="whitespace-pre-wrap text-[12.5px] text-text-2">{last.summary}</p>
      {last.findings.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {last.findings.map((f, i) => (
            <li key={i} className="flex min-w-0 items-start gap-2 text-[12.5px]">
              <span
                className={cn(
                  "mt-0.5 shrink-0 whitespace-nowrap rounded px-1.5 text-[11px]",
                  SEVERITY_TONE[f.severity],
                )}
              >
                {severityLabel(f.severity)}
              </span>
              <span className="min-w-0 text-text-2">
                {f.path && <code className="mr-1 text-[11.5px] text-text-3">{f.path}</code>}
                {f.text}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
