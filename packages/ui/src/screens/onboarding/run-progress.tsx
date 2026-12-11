import { IconChevronRight } from "@tabler/icons-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "../../components/primitives.js";
import { AskCard } from "../../drawer/session/events/ask-card.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import { Card, Progress, Say } from "./guide.js";
import { runOnboardingAction, type OnboardingUiFlow } from "./flow-shared.js";

/** What a failed run means, in the person's terms; the CLI's own text stays behind "详情". */
function runProblem(error: string | null, cli: string): string {
  if (error === "ONBOARDING_FIRST_WORK_INVALID")
    return msg("提议需要包含一项有明确归属和验收标准的工作，请重新提议。");
  const e = (error ?? "").toLowerCase();
  if (/no progress timeout|timed? ?out/.test(e))
    return msg("{0} 一分钟没有进展，已经停下。多半是连不上模型服务。", cli);
  if (
    /error sending request|connection (failed|refused|reset)|reconnect|websocket|network|enotfound|econn/.test(
      e,
    )
  )
    return msg("{0} 连不上模型服务。检查网络或代理后重试，也可以换一个 CLI。", cli);
  if (/401|unauthori[sz]ed|not logged in|log ?in|auth/.test(e))
    return msg("{0} 还没登录。在终端里登录后重试，也可以换一个 CLI。", cli);
  if (/rate.?limit|429|quota|usage limit/.test(e))
    return msg("{0} 的额度用完了。稍后重试，或者换一个 CLI。", cli);
  return msg("这次没有完成。");
}

/** Seconds since `since`, ticking once a second while `live`. */
function useElapsed(since: string | null | undefined, live: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);
  const start = since ? Date.parse(since) : NaN;
  return Number.isFinite(start) ? Math.max(0, Math.floor((now - start) / 1000)) : 0;
}

/** What the coordinator is doing: one line per batch of reads, its own words, and its questions. */
export function RunProgress({ flow, existing }: { flow: OnboardingUiFlow; existing: boolean }) {
  const s = useStore();
  const { bootstrap } = flow;
  const lines = useMemo(() => {
    const out: string[] = [];
    for (const event of bootstrap.events) {
      if (event.kind === "tools") {
        const reads = event.items.filter((t) => t.tool === "read" || t.tool === "search").length;
        const other = event.items.length - reads;
        if (reads) out.push(msg("读了 {0} 个文件", reads));
        if (other)
          out.push(
            event.items.find((t) => t.tool !== "read" && t.tool !== "search")?.summary ?? "",
          );
      }
    }
    return out.filter(Boolean).slice(-6);
  }, [bootstrap.events]);
  const request = bootstrap.request;
  const elapsed = useElapsed(request?.startedAt ?? request?.allocatedAt, bootstrap.isLive);
  const said = bootstrap.events.filter((e) => e.kind === "coordinator").at(-1);
  // A run that ended without a proposal has nothing to accept: offer a retry, not a dead end.
  const noProposal =
    bootstrap.state === "completed" && !bootstrap.plan && !flow.receipt?.firstAcceptedWork;
  const failed = bootstrap.state === "failed" || bootstrap.state === "stopped" || noProposal;
  const name = s.project?.name ?? "";
  const lead = s.helpers.agentById(flow.draft.coordinatorAgentId ?? s.project?.coordinatorId);
  const cli = lead?.providerName ?? "CLI";
  const detail =
    bootstrap.error && bootstrap.error !== "ONBOARDING_FIRST_WORK_INVALID" ? bootstrap.error : null;
  return (
    <>
      {(bootstrap.isLive || lines.length > 0) && (
        <motion.div layout="position" className="flex flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2 text-[13.5px] text-text-1">
            <span className="min-w-0 flex-1 truncate">
              {existing ? msg("正在了解 {0}", name) : msg("正在准备")}
            </span>
            {bootstrap.isLive && elapsed >= 5 && (
              <span className="shrink-0 font-mono text-[11.5px] text-text-3">{elapsed}s</span>
            )}
          </div>
          <Progress
            items={lines.length ? lines : [msg("读代码")]}
            current={bootstrap.isLive ? lines.length - 1 : lines.length}
          />
          {bootstrap.isLive && (
            <div className="mt-1 flex items-center gap-1">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => runOnboardingAction(flow.stopFirstRun())}
              >
                {msg("停止")}
              </Button>
            </div>
          )}
        </motion.div>
      )}
      {said && "text" in said && !bootstrap.plan && <Say>{said.text}</Say>}
      {bootstrap.pending.map((event) => (
        <AskCard
          key={event.id}
          e={event}
          disabled={flow.saving}
          onAnswer={(answer) => runOnboardingAction(flow.respondToFirstRun(event.id, answer))}
        />
      ))}
      {(failed || bootstrap.error) && (
        <Card
          label={msg("没有完成")}
          actions={
            <>
              <Button
                variant="primary"
                size="sm"
                onClick={() => runOnboardingAction(flow.retryFirstRun())}
              >
                {msg("重试")}
              </Button>
            </>
          }
        >
          <p role="alert" className="px-2.5 pt-1.5 text-[13px] leading-relaxed text-text-1">
            {bootstrap.state === "stopped" && !bootstrap.error
              ? msg("已停止。")
              : runProblem(bootstrap.error, cli)}
          </p>
          {detail && (
            <details className="group px-2.5 pb-1">
              <summary className="flex cursor-pointer list-none items-center gap-1 py-1 text-[12px] text-text-3 hover:text-text-2">
                <IconChevronRight size={12} className="transition-transform group-open:rotate-90" />
                {msg("详情")}
              </summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-block px-2.5 py-2 font-mono text-[11px] leading-relaxed text-text-3">
                {detail}
              </pre>
            </details>
          )}
        </Card>
      )}
    </>
  );
}
