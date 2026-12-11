import { type ReactNode, useState } from "react";

import { AgentAvatar, Button } from "../primitives.js";
import type { Attention } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { type BoardEntry, formatRelativeTime, useStore } from "../../store.js";

/*
 * 待我处理: the one place on the blackboard where the person acts. Everything
 * else on the board is read-only; every button that answers an agent, reviews
 * a candidate or unblocks work lives here, in the same order, every time.
 */

function RailSection({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-1.5">
      <h3 className="flex h-6 min-w-0 items-center gap-1.5 text-[12px] font-medium text-text-3">
        <span className="min-w-0 truncate">{title}</span>
        <span className="shrink-0 tabular-nums text-purple">{count}</span>
      </h3>
      <ul className="flex min-w-0 flex-col gap-1.5">{children}</ul>
    </section>
  );
}

/** Minimal context for one item: who, on what, and one line of detail. */
function RailItem({
  agentId,
  heading,
  detail,
  ago,
  children,
}: {
  agentId: string | null | undefined;
  heading: string;
  detail?: string | undefined;
  ago?: string | undefined;
  children: ReactNode;
}) {
  const s = useStore();
  const agent = agentId ? s.helpers.agentById(agentId) : undefined;
  return (
    <li className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-line-1 bg-panel-2 px-2.5 py-2">
      <div className="flex min-w-0 items-center gap-1.5 text-[12.5px]">
        {agent && <AgentAvatar agent={agent} size={16} badge={false} />}
        <span className="min-w-0 flex-1 truncate font-medium text-text-1" title={heading}>
          {heading}
        </span>
        {ago && (
          <span className="shrink-0 whitespace-nowrap font-mono text-[10.5px] text-text-3">
            {ago}
          </span>
        )}
      </div>
      {detail && (
        <p className="min-w-0 truncate text-[12px] text-text-2" title={detail}>
          {detail}
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</div>
    </li>
  );
}

function useResolver() {
  const s = useStore();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const resolve = (id: string, answer: string) => {
    if (busy.has(id) || !answer.trim()) return;
    setBusy((prev) => new Set(prev).add(id));
    void s
      .resolve(id, answer.trim())
      .catch(() => false)
      .then(() =>
        setBusy((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        }),
      );
  };
  return { busy, resolve };
}

function taskTitle(item: Attention, titleOf: (id: string) => string | undefined): string {
  return (item.task && titleOf(item.task)) || item.title;
}

function QuestionItem({
  item,
  heading,
  disabled,
  onAnswer,
}: {
  item: Attention;
  heading: string;
  disabled: boolean;
  onAnswer: (answer: string) => void;
}) {
  const [text, setText] = useState("");
  const send = () => {
    if (!text.trim()) return;
    onAnswer(text);
    setText("");
  };
  return (
    <RailItem agentId={item.who} heading={heading} detail={item.why || item.title} ago={item.ago}>
      {(item.options ?? []).map((option) => (
        <Button
          key={option}
          size="xs"
          variant="secondary"
          disabled={disabled}
          onClick={() => onAnswer(option)}
        >
          {option}
        </Button>
      ))}
      <form
        className="flex w-full min-w-0 items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <input
          aria-label={msg("回答")}
          value={text}
          disabled={disabled}
          onChange={(event) => setText(event.target.value)}
          placeholder={msg("输入回答…")}
          className="h-6 min-w-0 flex-1 truncate rounded-md border border-line-1 bg-panel px-2 text-[12px] text-text-1 outline-none placeholder:text-text-3 focus:border-line-2"
        />
        <Button size="xs" variant="primary" type="submit" disabled={disabled || !text.trim()}>
          {msg("发送")}
        </Button>
      </form>
    </RailItem>
  );
}

export function ActionRail({
  inScope,
  blockers,
}: {
  inScope: (taskId: string | null | undefined) => boolean;
  blockers: readonly BoardEntry[];
}) {
  const s = useStore();
  const { busy, resolve } = useResolver();
  const titleOf = (id: string) => s.helpers.taskById(id)?.title;

  const scoped = s.attention.filter((item) => inScope(item.task));
  const questions = scoped.filter((item) => item.kind === "question");
  const reviews = s.tasks.filter((t) => t.status === "review" && inScope(t.id));
  const total = questions.length + reviews.length + blockers.length;

  return (
    <aside
      aria-label={msg("待我处理")}
      className="flex w-full min-w-0 shrink-0 flex-col gap-3 rounded-lg border border-line-1 bg-panel p-3 lg:sticky lg:top-0 lg:w-[300px]"
    >
      <h2 className="flex h-6 min-w-0 items-center gap-1.5 text-[13px] font-semibold text-text-1">
        <span className="min-w-0 truncate">{msg("待我处理")}</span>
        {total > 0 && <span className="shrink-0 tabular-nums text-purple">{total}</span>}
      </h2>

      {total === 0 && (
        <p role="status" className="min-w-0 truncate text-[12.5px] text-text-3">
          {msg("目前没有需要你处理的事")}
        </p>
      )}

      <RailSection title={msg("待回答")} count={questions.length}>
        {questions.map((item) => (
          <QuestionItem
            key={item.id}
            item={item}
            heading={taskTitle(item, titleOf)}
            disabled={busy.has(item.id)}
            onAnswer={(answer) => resolve(item.id, answer)}
          />
        ))}
      </RailSection>

      <RailSection title={msg("待审查")} count={reviews.length}>
        {reviews.map((task) => (
          <RailItem
            key={task.id}
            agentId={s.helpers.ownerOf(task).agent?.id}
            heading={task.title}
            ago={task.updated}
          >
            <Button
              size="xs"
              variant="primary"
              onClick={() => s.open({ kind: "task", id: task.id, tab: "detail", pane: "diff" })}
            >
              {msg("审阅改动")}
            </Button>
          </RailItem>
        ))}
      </RailSection>

      <RailSection title={msg("阻塞")} count={blockers.length}>
        {blockers.map((entry) => {
          const task = entry.taskId ? s.helpers.taskById(entry.taskId) : undefined;
          return (
            <RailItem
              key={entry.id}
              agentId={entry.authorAgentId}
              heading={task?.title ?? entry.summary}
              detail={task ? entry.summary : undefined}
              ago={formatRelativeTime(entry.createdAt)}
            >
              {task ? (
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => s.open({ kind: "task", id: task.id, tab: "chat" })}
                >
                  {msg("打开任务")}
                </Button>
              ) : (
                <Button size="xs" variant="secondary" onClick={() => s.go("chat")}>
                  {msg("问总负责")}
                </Button>
              )}
            </RailItem>
          );
        })}
      </RailSection>
    </aside>
  );
}
