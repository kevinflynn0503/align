import { IconLayoutKanban, IconRobot, IconX } from "@tabler/icons-react";
import { type ReactNode, useMemo } from "react";

import { Button, IconButton, NodeMark, Timestamp } from "../components/primitives.js";
import { STATUS } from "../data/model.js";
import { msg } from "../lib/i18n.js";
import { formatRelativeTime, useRuns, useStore, workStateLabel } from "../store.js";

/*
 * The notification panel (interaction §9.1): a 360px column at the right of
 * the main area, under the tab strip, that the main content makes room for
 * rather than being covered by. Above, what waits on the person — 需要你 —
 * with its answers; below, what moved lately, newest first. Whether it is open
 * is the shell's own state (`notifications-state.ts`), not a place: it is
 * never a tab and never in the history, so it cannot be "gone back to".
 */

const PANEL_WIDTH = 360;
const FEED_LIMIT = 50;

const OUTCOME: { [outcome: string]: string } = {
  running: "运行中",
  waiting_human: "等你处理",
  done: "已完成",
  failed: "失败",
  stopped: "已停止",
  interrupted: "中断",
};

interface Activity {
  key: string;
  /** Epoch millis; the feed is sorted on it. */
  at: number;
  icon: ReactNode;
  text: string;
  when: string;
  open(): void;
}

/**
 * The first source of the feed: a task's last activity, a node's when the Host
 * stamps one, and each Run's start or end. A real activity record from the
 * Host replaces this later; the shape of a line stays.
 */
function useActivity(): Activity[] {
  const s = useStore();
  const runs = useRuns();
  const { tasks, nodes, helpers, project, open } = s;
  return useMemo(() => {
    const items: Activity[] = [];
    for (const t of tasks) {
      const state = workStateLabel(project?.workTypes, t) || msg(STATUS[t.status].label);
      items.push({
        key: `task:${t.id}`,
        at: t.updatedAtMs,
        icon: <IconLayoutKanban />,
        text: msg("任务《{0}》→ {1}", t.title, state),
        when: t.updated,
        open: () => open({ kind: "task", id: t.id, tab: "detail" }),
      });
    }
    for (const n of nodes) {
      const stamped = (n as { updatedAt?: string }).updatedAt;
      if (!stamped) continue;
      const state = workStateLabel(project?.workTypes, n);
      items.push({
        key: `node:${n.id}`,
        at: Date.parse(stamped) || 0,
        icon: <NodeMark title={n.title} size={16} />,
        text: state ? msg("节点《{0}》→ {1}", n.title, state) : msg("节点《{0}》已更新", n.title),
        when: formatRelativeTime(stamped),
        open: () => open({ kind: "node", id: n.id }),
      });
    }
    for (const r of runs) {
      const task = helpers.taskById(r.taskId);
      if (!task) continue;
      const at = r.endedAt ?? r.startedAt;
      items.push({
        key: `run:${r.id}`,
        at: Date.parse(at) || 0,
        icon: <IconRobot />,
        text: r.endedAt
          ? msg("Run 结束：{0} · {1}", task.title, msg(OUTCOME[r.outcome] ?? r.outcome))
          : msg("Run 开始：{0} · {1}", task.title, helpers.agentById(r.agentId)?.name ?? r.agentId),
        when: formatRelativeTime(at),
        open: () => open({ kind: "task", id: task.id, tab: "chat" }),
      });
    }
    return items.sort((a, b) => b.at - a.at).slice(0, FEED_LIMIT);
  }, [tasks, nodes, runs, helpers, project, open]);
}

function ActivityFeed() {
  const items = useActivity();
  if (items.length === 0)
    return (
      <p role="status" className="truncate px-3 py-2 text-[12.5px] text-text-3">
        {msg("还没有动态")}
      </p>
    );
  return (
    <ol className="flex flex-col gap-0.5">
      {items.map((item) => (
        <li key={item.key}>
          <button
            type="button"
            title={item.text}
            onClick={item.open}
            className="flex h-(--row) w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[12.5px] text-text-2 transition-colors hover:bg-hover hover:text-text-1"
          >
            <span className="inline-flex shrink-0 text-text-3 [&_svg]:size-4 [&_svg]:stroke-[1.75]">
              {item.icon}
            </span>
            <span className="min-w-0 flex-1 truncate">{item.text}</span>
            <Timestamp>{item.when}</Timestamp>
          </button>
        </li>
      ))}
    </ol>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col px-2 pb-2">
      <h3 className="flex h-8 shrink-0 items-center gap-1.5 px-2 text-[12px] font-medium text-text-3">
        <span className="min-w-0 truncate">{title}</span>
        {count ? <span className="shrink-0 tabular-nums text-purple">{count}</span> : null}
      </h3>
      {children}
    </section>
  );
}

function AttentionList() {
  const s = useStore();
  if (s.attention.length === 0) {
    return (
      <p role="status" className="truncate px-3 py-2 text-[12.5px] text-text-3">
        {msg("暂无需要处理的事项")}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-1.5 px-1">
      {s.attention.map((item) => {
        const task = item.task ? s.helpers.taskById(item.task) : undefined;
        return (
          <li
            key={item.id}
            className="flex flex-col gap-1.5 rounded-lg border border-line-1 bg-panel-2 px-3 py-2 text-[12.5px]"
          >
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="min-w-0 flex-1 truncate font-medium text-text-1">{item.title}</span>
              <Timestamp>{item.ago}</Timestamp>
            </div>
            {item.why && <p className="line-clamp-2 text-[12px] text-text-2">{item.why}</p>}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {task ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => s.open({ kind: "task", id: task.id, tab: "chat" })}
                >
                  {msg("打开")}
                </Button>
              ) : (
                <Button size="xs" variant="ghost" onClick={() => s.go("chat")}>
                  {msg("打开")}
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function NotificationsPanel({ onClose }: { onClose: () => void }) {
  const s = useStore();
  return (
    <aside
      aria-label={msg("通知")}
      className="flex shrink-0 flex-col border-l border-line-1 bg-panel"
      style={{ width: PANEL_WIDTH }}
    >
      <div className="flex h-[52px] shrink-0 items-center gap-2 pl-4 pr-2">
        <h2 className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{msg("通知")}</h2>
        <IconButton label={msg("关闭通知 · Esc")} onClick={onClose}>
          <IconX size={16} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <Section title={msg("需要你")} count={s.attention.length}>
          <AttentionList />
        </Section>
        <Section title={msg("最近动态")}>
          <ActivityFeed />
        </Section>
      </div>
    </aside>
  );
}
