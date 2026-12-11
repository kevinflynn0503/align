import { IconArrowLeft, IconX } from "@tabler/icons-react";
import { useEffect, useRef } from "react";

import { Button, IconButton } from "../components/primitives.js";
import { TaskDecision } from "../components/work-detail/task-decision.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";
import { useAgentRunActions, useReviewOf, useRuns, useStore, useTaskEvents } from "../store.js";
import type { Task } from "../data/model.js";

import { AssignCard } from "./assign-card.js";
import { ConflictCard } from "./conflict-card.js";
import { ReviewPane } from "./review/index.js";
import { SessionPane } from "./session/index.js";
import { SessionStatus } from "./session/status-bar.js";
import { Composer } from "../shell/Composer.js";
import type { TurnOverride } from "../shell/turn-override.js";
import { Timeline } from "./session/timeline.js";

/** Running, answering an Agent and reviewing its change have their own surface. */
export function RunDetail({
  id,
  pane,
  runId,
}: {
  id: string;
  pane: "chat" | "diff";
  runId?: string;
}) {
  const s = useStore();
  const task = s.helpers.taskById(id);
  const selectedRun = useRuns().find((run) => run.id === runId && run.taskId === id);
  const review = useReviewOf(runId ?? task?.runId);
  const selectedLive = Boolean(
    selectedRun && ["running", "waiting_human"].includes(selectedRun.outcome),
  );
  const historical = Boolean(runId && !selectedLive);
  if (!task) return null;
  const select = (next: "chat" | "diff") =>
    s.open({ kind: "task", id, tab: "chat", pane: next, ...(runId ? { runId } : {}) });
  const shownTask: Task =
    runId && selectedRun
      ? {
          ...task,
          runId,
          assignee: { kind: "agent", id: selectedRun.agentId },
          runLive: selectedLive,
          runModel: selectedRun.model,
          runEffort: selectedRun.effort,
          changed: selectedRun.changedFiles,
          interrupted: false,
          status: selectedLive
            ? selectedRun.outcome === "waiting_human"
              ? "waiting"
              : "running"
            : task.status,
        }
      : task;
  const panes: { value: "chat" | "diff"; label: string }[] = [
    { value: "chat", label: msg("会话") },
    ...(review ? [{ value: "diff" as const, label: msg("改动 {0}", review.files.length) }] : []),
  ];
  return (
    <>
      <header className="flex h-12 min-w-0 shrink-0 items-center gap-2 border-b border-line-1 px-3">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => s.open({ kind: "task", id, tab: "detail" })}
        >
          <IconArrowLeft size={14} /> {msg("返回工作详情")}
        </Button>
        <span
          className="min-w-0 flex-1 truncate text-[13px] font-medium text-text-1"
          title={task.title}
        >
          {task.title}
        </span>
        {historical && (
          <span className="shrink-0 whitespace-nowrap text-xs text-text-3">{msg("只读")}</span>
        )}
        <nav aria-label={msg("运行")} className="flex shrink-0 gap-1">
          {panes.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={pane === item.value}
              onClick={() => select(item.value)}
              className={cn(
                "inline-flex h-(--row) shrink-0 items-center whitespace-nowrap rounded-md px-2.5 text-[12px]",
                pane === item.value ? "bg-active text-text-1" : "text-text-2 hover:bg-hover",
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>
        {historical ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => s.open({ kind: "task", id, tab: "chat" })}
          >
            {msg("打开当前会话")}
          </Button>
        ) : !runId ? (
          <TaskDecision t={task} />
        ) : null}
        <IconButton label={msg("关闭 · Esc")} onClick={s.close}>
          <IconX size={16} />
        </IconButton>
      </header>
      {runId && !selectedRun ? (
        <p role="status" className="p-6 text-[13px] text-text-3">
          {msg("这次运行记录当前不可用。")}
        </p>
      ) : pane === "diff" ? (
        review ? (
          <ReviewPane t={shownTask} review={review} readOnly={Boolean(runId)} />
        ) : (
          <p role="status" className="p-6 text-[13px] text-text-3">
            {msg("尚无可审查的改动")}
          </p>
        )
      ) : runId ? (
        <SelectedSession key={runId} task={shownTask} runId={runId} live={selectedLive} />
      ) : (
        <>
          <div className="shrink-0 px-4 pt-3 empty:hidden">
            <AssignCard taskId={id} />
            <ConflictCard taskId={id} />
          </div>
          <SessionPane key={task.id} t={task} autoFocus />
        </>
      )}
    </>
  );
}

function SelectedSession({ task, runId, live }: { task: Task; runId: string; live: boolean }) {
  const s = useStore();
  const actions = useAgentRunActions();
  const events = useTaskEvents(task.id, runId);
  const mounted = useRef(true);
  const currentTarget = useRef("");
  currentTarget.current = `${s.project?.repoRoot}\n${task.id}\n${runId}`;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const agent = s.agents.find((item) => item.id === task.assignee?.id);
  const selectedAgent = agent
    ? { ...agent, model: task.runModel ?? agent.model, effort: task.runEffort ?? agent.effort }
    : undefined;
  const send = async (text: string, override: TurnOverride) => {
    const target = currentTarget.current;
    const options = {
      ...(override.model !== undefined ? { model: override.model } : {}),
      ...(override.effort !== undefined ? { effort: override.effort } : {}),
      ...(override.attachments?.length ? { attachments: override.attachments } : {}),
    };
    const receipt = await actions.say(runId, text, options);
    if (!receipt) return false;
    if (!mounted.current || currentTarget.current !== target) return true;
    if (receipt.id !== runId) s.open({ kind: "task", id: task.id, tab: "chat", runId: receipt.id });
    return true;
  };
  return (
    <>
      <Timeline key={runId} t={task} events={events} readOnly={!live} />
      <SessionStatus t={task} events={events} />
      {actions.error && (
        <p role="alert" className="px-4 py-2 text-[12px] text-red">
          {actions.error}
        </p>
      )}
      {live && (
        <div className="shrink-0 p-3">
          <div className="mb-2 flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={Boolean(actions.busy)}
              onClick={() => void actions.cancel(runId)}
            >
              {msg("停止执行")}
            </Button>
          </div>
          <Composer
            agent={selectedAgent}
            agents={selectedAgent ? [selectedAgent] : []}
            onAgent={() => undefined}
            onSend={send}
            ariaLabel={msg("执行消息")}
            placeholder={msg("继续这次会话，@ 可引用文件、任务或会话")}
            node={task.node}
            disabled={Boolean(actions.busy)}
            autoFocus
          />
        </div>
      )}
    </>
  );
}
