import { IconArrowRight } from "@tabler/icons-react";

import { msg } from "../../lib/i18n.js";
import { BoardTimeline } from "../board/board-entry-card.js";
import { useBoardEntries, useReviewOf, useRuns, useStore } from "../../store.js";
import { Markdown } from "../markdown.js";
import { AgentAvatar, Button } from "../primitives.js";
import { StateDot } from "../pickers/marks.js";

import { Section } from "./section.js";
import { WorkSupervision } from "./supervision.js";
import type { Work } from "./use-work.js";

/** History links to the execution surface; questions and conversation controls live there. */
export function WorkActivity({ work }: { work: Work }) {
  return (
    <>
      <WorkResult work={work} />
      {work.task && <TaskCoordination taskId={work.task.id} />}
      {work.task && <WorkSupervision work={work} />}
      {work.task && <TaskActivity work={work} />}
    </>
  );
}

function WorkResult({ work }: { work: Work }) {
  const result = work.task?.result ?? work.node?.result;
  if (!result) return null;
  return (
    <Section title={msg("结果")}>
      {result.summary && <Markdown content={result.summary} compact />}
      {result.checks.map((check, index) => (
        <div key={index} className="flex min-w-0 items-start gap-3 py-1 text-[13px] leading-[1.6]">
          <span className="min-w-0 flex-1 text-text-1">{check.name}</span>
          <span className="shrink-0 whitespace-nowrap text-text-2">
            {check.status === "passed"
              ? msg("通过")
              : check.status === "failed"
                ? msg("未通过")
                : msg("待验证")}
          </span>
        </div>
      ))}
    </Section>
  );
}

function TaskActivity({ work }: { work: Work }) {
  const s = useStore();
  const t = work.task!;
  const runs = useRuns()
    .filter((run) => run.taskId === t.id)
    .toSorted((a, b) => b.startedAt.localeCompare(a.startedAt));
  const review = useReviewOf(t.runId);
  const agent = s.helpers.ownerOf(t).agent;
  const openRun = () => s.open({ kind: "task", id: t.id, tab: "chat" });
  const outcome = {
    running: msg("运行中"),
    waiting_human: msg("等你处理"),
    done: msg("已结束"),
    failed: msg("失败"),
    stopped: msg("已停止"),
    interrupted: msg("已中断"),
  };
  return (
    <Section
      title={msg("活动")}
      right={
        (runs.length > 0 || agent) && (
          <Button variant="link" size="xs" onClick={openRun}>
            {runs.length ? msg("查看运行") : msg("打开会话")} <IconArrowRight size={12} />
          </Button>
        )
      }
    >
      {runs.length ? (
        <ul className="flex flex-col gap-2">
          {runs.map((run) => (
            <li key={run.id}>
              <button
                type="button"
                onClick={openRun}
                className="flex h-(--row) w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-[12.5px] hover:bg-hover"
              >
                <AgentAvatar agent={s.helpers.agentById(run.agentId)} size={18} />
                <span className="min-w-0 flex-1 truncate text-text-1">
                  {s.helpers.agentById(run.agentId)?.name ?? msg("未指定")}
                </span>
                <StateDot
                  tone={
                    run.outcome === "running" ? "blue" : run.outcome === "failed" ? "red" : "grey"
                  }
                  pulse={run.outcome === "running"}
                />
                <span className="shrink-0 whitespace-nowrap text-text-2">
                  {outcome[run.outcome]}
                </span>
                <time dateTime={run.startedAt} className="min-w-0 truncate text-text-3">
                  {new Date(run.startedAt).toLocaleString()}
                </time>
              </button>
              {run.summary && (
                <p className="mt-1 line-clamp-2 text-[12.5px] text-text-3">{run.summary}</p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12.5px] text-text-3">
          {agent
            ? msg("暂无运行记录。派给 {0} 后，可在这里查看执行过程。", agent.name)
            : msg("暂无运行记录")}
        </p>
      )}
      {t.note && <p className="mt-2 text-[12.5px] text-amber">{t.note}</p>}
      {review && (
        <Button
          variant="link"
          size="xs"
          className="mt-2"
          onClick={() => s.open({ kind: "task", id: t.id, tab: "detail", pane: "diff" })}
        >
          {msg("{0} 个文件的改动", review.files.length)} <IconArrowRight size={12} />
        </Button>
      )}
    </Section>
  );
}

function TaskCoordination({ taskId }: { taskId: string }) {
  const { entries } = useBoardEntries({ taskId, limit: 100, excludeProgress: true });
  const records = entries.filter(
    (e) =>
      (e.taskId ?? (e.scopeType === "task" ? e.scopeId : null)) === taskId && e.kind !== "progress",
  );
  if (!records.length) return null;
  return (
    <Section title={msg("协同记录")}>
      <BoardTimeline entries={records} compact />
    </Section>
  );
}
