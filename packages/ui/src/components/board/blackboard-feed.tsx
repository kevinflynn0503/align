import { IconAlertTriangle, IconArrowUp, IconArrowDown, IconUser } from "@tabler/icons-react";
import { type ReactNode, useMemo, useState } from "react";

import { AgentAvatar } from "../primitives.js";
import type { Agent } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import {
  type BoardClaim,
  type BoardEntry,
  type BoardEntryKind,
  type BoardScopeType,
  type LiveRunEntry,
  formatClockTime,
  formatRelativeTime,
  useBoardClaims,
  useBoardEntries,
  useStore,
} from "../../store.js";
import { workIsClosed } from "../../store/work-types.js";
import { ActionRail } from "./action-rail.js";
import { BoardTimeline, boardKindLabel } from "./board-entry-card.js";
import { useBoardScope } from "./scope.js";

/*
 * The blackboard: a read-only situation view on the left — what is moving,
 * what is waiting on a prerequisite, what the agents recorded for each other —
 * and on the right the 待我处理 rail, the only place on the board with buttons
 * that act. Every section hides itself when it has nothing to say.
 */

type RecordKind = Exclude<BoardEntryKind, "progress">;
type RecordFilter = "all" | RecordKind;
const RECORD_KINDS: readonly RecordKind[] = [
  "handoff",
  "completed",
  "decision",
  "blocker",
  "digest",
];

function pathsOverlap(a: string, b: string): boolean {
  const norm = (value: string) =>
    value
      .trim()
      .replace(/^\.\/+/, "")
      .replace(/\/\*\*?$/, "")
      .replace(/\/+$/, "");
  const left = norm(a);
  const right = norm(b);
  if (!left || !right) return false;
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

/** Paths claimed by two or more live runs at once, with who holds them. */
function livePathConflicts(
  claims: readonly BoardClaim[],
  liveRunIds: ReadonlySet<string>,
  agentNameOf: (agentId: string | null | undefined) => string,
): string[] {
  const active = claims.filter((c) => liveRunIds.has(c.runId));
  const collisions = new Map<string, Set<string>>();
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      if (a.runId === b.runId) continue;
      for (const pa of a.paths) {
        for (const pb of b.paths) {
          if (!pathsOverlap(pa, pb)) continue;
          const key = pa.length <= pb.length ? pa : pb;
          const holders = collisions.get(key) ?? new Set<string>();
          holders.add(agentNameOf(a.agentId)).add(agentNameOf(b.agentId));
          collisions.set(key, holders);
        }
      }
    }
  }
  return [...collisions.entries()].map(
    ([path, holders]) => `${path}（${[...holders].join(" / ")}）`,
  );
}

interface DependencyWait {
  readonly id: string;
  readonly kind: "task" | "node";
  readonly title: string;
  readonly owner: Agent | undefined;
  readonly firstBlocker: string;
  readonly more: number;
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
    <section aria-label={title} className="flex min-w-0 flex-col gap-1.5">
      <h2 className="flex h-6 min-w-0 items-center gap-1.5 text-[12px] font-medium text-text-3">
        <span className="min-w-0 truncate">{title}</span>
        {count !== undefined && <span className="shrink-0 tabular-nums">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

const PHASE_CHIP: Record<LiveRunEntry["phase"], { label: () => string; tone: string }> = {
  running: { label: () => msg("执行中"), tone: "bg-tint-blue text-blue" },
  waiting_human: { label: () => msg("等你处理"), tone: "bg-tint-amber text-amber" },
  queued: { label: () => msg("排队中"), tone: "bg-panel-2 text-text-2" },
};

function LiveRunRow({ entry }: { entry: LiveRunEntry }) {
  const s = useStore();
  const title = entry.task
    ? entry.task.title
    : entry.run.purpose === "supervision"
      ? msg("监督复核")
      : msg("与 {0} 的对话", entry.agent?.name ?? msg("智能体"));
  const open = () => {
    if (entry.task) s.open({ kind: "task", id: entry.task.id, tab: "chat", runId: entry.run.id });
    else if (entry.agent?.id === s.project?.coordinatorId) s.go("chat");
    else if (entry.agent) s.go(`agent:${entry.agent.id}`);
  };
  const chip = PHASE_CHIP[entry.phase];
  return (
    <button
      type="button"
      onClick={open}
      className="flex h-(--row) w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-[12.5px] transition-colors hover:bg-hover"
    >
      {entry.agent ? (
        <AgentAvatar agent={entry.agent} size={16} badge={false} />
      ) : (
        <IconUser size={14} className="shrink-0 text-text-3" />
      )}
      <span className="max-w-[30%] min-w-0 shrink-0 truncate font-medium text-text-1">
        {entry.agent?.name ?? entry.run.agentId}
      </span>
      <span className="min-w-0 flex-1 truncate text-text-2" title={title}>
        {title}
      </span>
      <span
        className={cn(
          "shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10.5px] font-medium",
          chip.tone,
        )}
        title={entry.queueReason}
      >
        {chip.label()}
      </span>
      <span
        className="w-14 shrink-0 whitespace-nowrap text-right font-mono text-[10.5px] text-text-3"
        title={formatClockTime(entry.run.startedAt)}
      >
        {formatRelativeTime(entry.run.startedAt)}
      </span>
    </button>
  );
}

function StatusLine({ runs }: { runs: readonly LiveRunEntry[] }) {
  const count = (phase: LiveRunEntry["phase"]) => runs.filter((r) => r.phase === phase).length;
  const running = count("running");
  const waiting = count("waiting_human");
  const queued = count("queued");
  const chip = "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2";
  return (
    <div
      role="status"
      className="flex min-w-0 flex-wrap items-center gap-1.5 font-mono text-[11.5px] tabular-nums"
    >
      {runs.length === 0 ? (
        <span className={cn(chip, "bg-panel-2 font-sans text-text-3")}>{msg("全部空闲")}</span>
      ) : (
        <>
          {running > 0 && (
            <span className={cn(chip, "bg-tint-blue text-blue")}>
              <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-blue" />
              {msg("{0} 运行中", running)}
            </span>
          )}
          {waiting > 0 && (
            <span className={cn(chip, "bg-tint-amber text-amber")}>
              {msg("{0} 待确认", waiting)}
            </span>
          )}
          {queued > 0 && (
            <span className={cn(chip, "bg-panel-2 text-text-2")}>{msg("{0} 排队中", queued)}</span>
          )}
        </>
      )}
    </div>
  );
}

export function BlackboardFeed({
  scopeType = "channel",
  scopeId,
  floatingComposer = false,
}: {
  scopeType?: BoardScopeType;
  scopeId: string;
  floatingComposer?: boolean;
}) {
  const s = useStore();
  const scope = useBoardScope(scopeType, scopeId);
  const { entries } = useBoardEntries({ scopeType, scopeId, excludeProgress: true, limit: 100 });
  const claims = useBoardClaims(scopeType === "channel" ? scopeId : undefined);
  const [reverse, setReverse] = useState(false);
  const [filter, setFilter] = useState<RecordFilter>("all");

  const waits = useMemo<DependencyWait[]>(() => {
    const out: DependencyWait[] = [];
    const seen = new Set<string>();
    const push = (
      id: string,
      kind: "task" | "node",
      title: string,
      owner: Agent | undefined,
      deps: readonly { fulfilled: boolean; title: string }[] | undefined,
    ) => {
      const unmet = (deps ?? []).filter((d) => !d.fulfilled);
      if (unmet.length === 0) return;
      seen.add(id);
      out.push({ id, kind, title, owner, firstBlocker: unmet[0]!.title, more: unmet.length - 1 });
    };
    for (const t of s.tasks) {
      if (scope.channelScoped && !scope.subtreeIds.has(t.node)) continue;
      if (workIsClosed(s.project?.workTypes, t)) continue;
      push(t.id, "task", t.title, s.helpers.ownerOf(t).agent, t.dependencies);
    }
    for (const n of s.nodes) {
      if (scope.channelScoped && !scope.subtreeIds.has(n.id)) continue;
      if (seen.has(n.id) || n.workState === "done" || n.workState === "canceled") continue;
      push(n.id, "node", n.title, s.helpers.agentById(n.owner), n.dependencies);
    }
    return out;
  }, [s.helpers, s.nodes, s.project?.workTypes, s.tasks, scope.channelScoped, scope.subtreeIds]);

  const conflicts = useMemo(() => {
    const liveIds = new Set(scope.allLiveRuns.map((r) => r.run.id));
    return livePathConflicts(claims, liveIds, (id) =>
      id ? (s.helpers.agentById(id)?.name ?? id) : msg("智能体"),
    );
  }, [claims, scope.allLiveRuns, s.helpers]);

  const records = useMemo(
    () =>
      entries
        .filter((e): e is BoardEntry & { kind: RecordKind } => e.kind !== "progress")
        .sort((a, b) => b.seq - a.seq || b.createdAt.localeCompare(a.createdAt)),
    [entries],
  );
  const blockers = useMemo(() => records.filter((e) => e.kind === "blocker"), [records]);
  const presentKinds = RECORD_KINDS.filter((k) => records.some((e) => e.kind === k));
  const active = filter !== "all" && presentKinds.includes(filter) ? filter : "all";
  const shown = active === "all" ? records : records.filter((e) => e.kind === active);

  return (
    <div className={cn("min-h-0 flex-1 overflow-y-auto bg-panel", floatingComposer && "pb-24")}>
      <div className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col-reverse gap-5 px-6 pt-4 pb-6 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <StatusLine runs={scope.liveRuns} />

          {conflicts.length > 0 && (
            <div
              role="alert"
              className="flex h-(--row) min-w-0 items-center gap-1.5 rounded-lg bg-tint-amber px-2.5 text-[12px] text-amber"
            >
              <IconAlertTriangle size={13.5} className="shrink-0" />
              <span className="min-w-0 truncate" title={conflicts.join("，")}>
                {msg("路径重叠：{0}", conflicts.join("，"))}
              </span>
            </div>
          )}

          {scope.liveRuns.length > 0 && (
            <Section title={msg("正在进行")} count={scope.liveRuns.length}>
              <div className="flex min-w-0 flex-col">
                {scope.liveRuns.map((entry) => (
                  <LiveRunRow key={entry.run.id} entry={entry} />
                ))}
              </div>
            </Section>
          )}

          {waits.length > 0 && (
            <Section title={msg("等待前置")} count={waits.length}>
              <div className="flex min-w-0 flex-col">
                {waits.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      item.kind === "task"
                        ? s.open({ kind: "task", id: item.id, tab: "detail" })
                        : s.open({ kind: "node", id: item.id })
                    }
                    className="flex h-(--row) w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-[12.5px] transition-colors hover:bg-hover"
                  >
                    {item.owner && <AgentAvatar agent={item.owner} size={16} badge={false} />}
                    <span className="min-w-0 flex-1 truncate text-text-1" title={item.title}>
                      {item.title}
                    </span>
                    <span
                      className="max-w-[45%] min-w-0 shrink truncate text-[11.5px] text-text-3"
                      title={item.firstBlocker}
                    >
                      {msg("等待 {0}", item.firstBlocker)}
                    </span>
                    {item.more > 0 && (
                      <span className="shrink-0 whitespace-nowrap font-mono text-[10.5px] text-text-3">
                        +{item.more}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </Section>
          )}

          {records.length > 0 && (
            <Section title={msg("协同记录")}>
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                {presentKinds.length > 1 &&
                  (["all", ...presentKinds] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={active === opt}
                      onClick={() => setFilter(opt)}
                      className={cn(
                        "inline-flex h-(--row) shrink-0 cursor-pointer items-center whitespace-nowrap rounded-md px-2.5 text-[12px] transition-colors",
                        active === opt
                          ? "bg-tint-purple font-medium text-purple"
                          : "text-text-2 hover:bg-hover hover:text-text-1",
                      )}
                    >
                      {opt === "all" ? msg("全部") : boardKindLabel(opt)}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => setReverse((v) => !v)}
                  className="ml-auto inline-flex h-(--row) shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2 text-[12px] text-text-2 hover:bg-hover"
                >
                  {reverse ? <IconArrowUp size={14} /> : <IconArrowDown size={14} />}
                  {reverse ? msg("最新在前") : msg("从早到晚")}
                </button>
              </div>
              <BoardTimeline entries={shown} reverse={reverse} filtered={active !== "all"} />
            </Section>
          )}
        </div>

        <ActionRail inScope={scope.inScope} blockers={blockers} />
      </div>
    </div>
  );
}
