import { useQuery, useQueryClient } from "@tanstack/react-query";
import { IconTrash } from "@tabler/icons-react";
import { useState } from "react";

import { ConfirmModal } from "../../components/confirm-modal.js";
import { Button } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";

import { ROW } from "../settings/row.js";

/*
 * 工作区 (32 §9): one worktree per dispatched task, plus the Run directories
 * under the state dir. The page exists so the disk cost is visible before it
 * hurts, and so "clean up what is already merged" is one button rather than a
 * shell session. A dirty worktree is listed but never cleaned.
 */

function WorkspacesBody() {
  const s = useStore();
  const client = useQueryClient();
  const [cleaning, setCleaning] = useState(false);
  const [confirmClean, setConfirmClean] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const usage = useQuery({
    queryKey: ["workspace-usage", s.project?.repoRoot ?? ""],
    queryFn: () => s.workspaceUsage(),
  });
  const data = usage.data ?? null;

  if (usage.error)
    return (
      <div role="alert" className="p-4 text-[12px] text-red">
        {msg(
          "无法读取工作区：{0}",
          usage.error instanceof Error ? usage.error.message : String(usage.error),
        )}
        <Button variant="ghost" size="xs" onClick={() => void usage.refetch()}>
          {msg("重试")}
        </Button>
      </div>
    );

  if (!data)
    return (
      <div className={ROW}>
        <span className="text-text-3">
          {usage.isPending ? msg("正在统计…") : msg("这个版本看不到工作区占用")}
        </span>
      </div>
    );

  return (
    <>
      {data.worktrees.map((w) => {
        const task = w.task ? s.helpers.taskById(w.task) : undefined;
        return (
          <div key={w.path} className={ROW}>
            <div className="min-w-0 flex-1">
              <p className="min-w-0 truncate text-[12px]" title={task?.title}>
                {task?.title ?? msg("执行工作区")}
              </p>
              <p className="min-w-0 truncate font-mono text-[11px] text-text-3" title={w.path}>
                {w.path}
              </p>
              {w.reason && (
                <p className="min-w-0 truncate text-[11px] text-text-3" title={w.reason}>
                  {w.reason}
                </p>
              )}
            </div>
            <span className="inline-flex shrink-0 items-center gap-3 text-[12px] text-text-3">
              {(w.state || w.dirty) && (
                <span className="shrink-0 whitespace-nowrap text-text-3">
                  {workspaceState(w.state || "dirty")}
                </span>
              )}
              {w.recoverable && w.workspaceId && w.commit && (
                <Button
                  size="xs"
                  variant="secondary"
                  loading={restoring === w.workspaceId}
                  disabled={cleaning}
                  onClick={() => {
                    setRestoring(w.workspaceId!);
                    void s
                      .restoreWorkspace(w.workspaceId!, w.commit!)
                      .then(() => client.invalidateQueries({ queryKey: ["workspace-usage"] }))
                      .finally(() => setRestoring(null));
                  }}
                >
                  {msg("恢复已提交内容")}
                </Button>
              )}
              {w.resumeRunId &&
                task?.runId === w.resumeRunId &&
                w.state !== "missing" &&
                w.state !== "unavailable" && (
                  <Button size="xs" variant="ghost" onClick={() => s.resumeRun(task.id)}>
                    {msg("继续执行")}
                  </Button>
                )}
              <span className="w-[68px] shrink-0 whitespace-nowrap text-right font-mono tabular-nums">
                {w.size}
              </span>
            </span>
          </div>
        );
      })}
      {data.worktrees.length === 0 && (
        <div className={ROW}>
          <span className="text-text-3">{msg("现在没有工作树")}</span>
        </div>
      )}
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("合计")}</p>
          <p className="truncate text-[11.5px] tabular-nums text-text-3">
            {msg("{0} 个 Run 目录 · {1}", data.runs.count, data.runs.size)}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-3">
          <span className="whitespace-nowrap font-mono text-[12px] tabular-nums text-text-2">
            {data.total}
          </span>
          <Button
            variant="secondary"
            size="xs"
            leftSection={<IconTrash size={13} />}
            loading={cleaning}
            disabled={restoring !== null}
            onClick={() => setConfirmClean(true)}
          >
            {msg("清理已合并")}
          </Button>
        </span>
      </div>
      <ConfirmModal
        opened={confirmClean}
        title={msg("清理已合并的工作区")}
        confirmLabel={msg("清理")}
        onConfirm={() => {
          setCleaning(true);
          void s
            .cleanWorkspaces()
            .then(() => client.invalidateQueries({ queryKey: ["workspace-usage"] }))
            .finally(() => setCleaning(false));
        }}
        onClose={() => setConfirmClean(false)}
      >
        <p>
          {msg(
            "将移除 {0} 个已合并的工作区目录，释放约 {1}。",
            data.reclaimable?.count ?? 0,
            data.reclaimable?.size ?? "0 B",
          )}
        </p>
        <p>{msg("任务和执行记录会保留，可以随时恢复已提交的内容。")}</p>
      </ConfirmModal>
    </>
  );
}

/** The project page's 工作区 section: disk cost of every dispatched task's worktree. */
export function WorkspacesPanel() {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-12 pt-6 [scrollbar-gutter:stable]">
      <div className="mx-auto max-w-[820px]">
        <p className="mb-2 text-[11.5px] text-text-3">{msg("查看占用并清理已经合并的工作区")}</p>
        <div className="divide-y divide-line-1 rounded-xl bg-panel-2 px-4">
          <WorkspacesBody />
        </div>
      </div>
    </div>
  );
}

function workspaceState(state: string): string {
  const labels: Record<string, string> = {
    ready: msg("可清理"),
    running: msg("正在执行"),
    interrupted: msg("等待恢复执行"),
    unfinished: msg("工作尚未结束"),
    dirty: msg("有未提交改动"),
    unmerged: msg("提交尚未合入"),
    missing: msg("目录缺失"),
    unavailable: msg("无法读取"),
    preview: msg("预览正在使用"),
    unmanaged: msg("没有执行记录"),
    locked: msg("已锁定"),
  };
  return labels[state] ?? state;
}
