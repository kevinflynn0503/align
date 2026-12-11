import { IconExternalLink, IconGitBranch, IconRefresh } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { DiffView } from "../../components/diff/view.js";
import { Button, Empty, IconButton } from "../../components/primitives.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { Header } from "../../shell/TopBar.js";
import {
  useGitBranchHistory,
  useGitCommitChanges,
  useGitHistory,
  useStore,
  useViewState,
} from "../../store.js";

import { CommitGraph } from "./graph.js";
import { BranchPicker } from "./branch-picker.js";

/** Only web links may leave the repository view; SSH remotes are converted
 * to a web URL without retaining credentials. Local paths stay plain text. */
function remoteLink(remote: string | null | undefined): string | null {
  if (!remote) return null;
  const ssh = /^(?:[^@]+@)?([^:/]+):(.+)$/.exec(remote);
  const raw = ssh && !remote.includes("://") ? `https://${ssh[1]}/${ssh[2]}` : remote;
  try {
    const url = new URL(raw);
    if (url.protocol === "ssh:")
      return `https://${url.hostname}${url.pathname.replace(/\.git$/, "")}`;
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.username = "";
    url.password = "";
    url.pathname = url.pathname.replace(/\.git$/, "");
    return url.href;
  } catch {
    return null;
  }
}

export function CodeScreen() {
  const s = useStore();
  const history = useGitHistory();
  const [selection, setSelection] = useViewState<{
    repo: string;
    hash: string | null;
    branch: string | null;
  }>("commit", { repo: "", hash: null, branch: null });
  const located = useRef<string | null>(null);
  const historyPane = useRef<HTMLDivElement>(null);
  const repo = s.project?.repoRoot ?? "";
  const [scope, setScope] = useViewState<"branch" | "all">("history-scope", "branch");
  const initial =
    history.branches.find((branch) => branch.name === s.file) ??
    history.branches.find((branch) => branch.current) ??
    history.branches.find((branch) => !branch.remote) ??
    history.branches[0];
  const branch =
    (selection.repo === repo
      ? history.branches.find((item) => item.name === selection.branch)
      : undefined) ?? initial;
  const branchHistory = useGitBranchHistory(scope === "branch" ? (branch?.hash ?? null) : null);
  const commits = scope === "all" || !branch ? history.commits : branchHistory.commits;
  const selected =
    selection.repo === repo && commits.some((commit) => commit.hash === selection.hash)
      ? selection.hash
      : (branch?.hash ?? commits[0]?.hash ?? null);
  const commit = commits.find((item) => item.hash === selected);
  useEffect(() => {
    if (historyPane.current) historyPane.current.scrollTop = 0;
  }, [repo, branch?.ref, scope]);
  const changes = useGitCommitChanges(selected);
  const [path, setPath] = useState<string | null>(null);
  const file = changes.files.find((item) => item.path === path) ?? changes.files[0];
  const url = remoteLink(s.project?.remoteUrl);
  const selectedRefs = history.branches
    .filter((ref) => ref.name === branch?.name || ref.hash === selected)
    .map((ref) => ref.name);
  const related = s.tasks.filter(
    (task) =>
      (task.branch && selectedRefs.includes(task.branch)) ||
      history.taskBranches.some(
        (link) => link.taskId === task.id && selectedRefs.includes(link.branch),
      ),
  );

  useEffect(() => {
    const target = history.branches.find((item) => item.name === s.file);
    const key = `${repo}:${s.file}`;
    if (target && located.current !== key) {
      located.current = key;
      setScope("branch");
      setSelection({ repo, hash: target.hash, branch: target.name });
    }
  }, [s.file, repo, history.branches, setSelection, setScope]);

  const select = (hash: string) => {
    setSelection({ repo, hash, branch: branch?.name ?? null });
    setPath(null);
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header
        title={msg("代码")}
        right={
          <>
            {url && (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-[var(--row)] max-w-[160px] min-w-0 cursor-pointer items-center gap-1.5 rounded px-2 text-[12px] text-text-2 hover:bg-hover"
              >
                <IconExternalLink size={14} className="shrink-0" />
                <span className="min-w-0 truncate">{msg("远端仓库")}</span>
              </a>
            )}
            <IconButton
              label={msg("刷新")}
              disabled={history.refreshing}
              onClick={() => {
                history.refresh();
                branchHistory.refresh();
                changes.refresh();
              }}
            >
              <IconRefresh size={15} />
            </IconButton>
          </>
        }
      />
      {history.loading ? (
        <Empty icon={<IconGitBranch />}>{msg("正在读取分支与提交…")}</Empty>
      ) : history.error ? (
        <div role="alert" className="p-5 text-[12px] text-red">
          {msg("无法读取代码历史：{0}", history.error)}
          <Button className="ml-2" onClick={history.refresh}>
            {msg("重试")}
          </Button>
        </div>
      ) : history.commits.length === 0 || !history.supported ? (
        <Empty icon={<IconGitBranch />}>
          {history.supported ? msg("尚无可显示的分支与提交。") : msg("当前连接不提供 Git 历史。")}
        </Empty>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(260px,0.9fr)_minmax(280px,1.1fr)] overflow-auto border-t border-line-1">
          <section
            aria-label={msg("分支与提交")}
            className="flex min-h-0 min-w-0 flex-col border-r border-line-1"
          >
            <div className="flex h-[calc(var(--row)+16px)] shrink-0 items-center gap-1 border-b border-line-1 px-2">
              <BranchPicker
                branches={history.branches}
                selected={branch}
                onSelect={(chosen) => {
                  setScope("branch");
                  setSelection({ repo, hash: chosen.hash, branch: chosen.name });
                  setPath(null);
                }}
              />
              <Button
                variant={scope === "all" ? "purple" : "ghost"}
                size="xs"
                aria-pressed={scope === "all"}
                onClick={() => setScope(scope === "all" ? "branch" : "all")}
              >
                {msg("全部分支")}
              </Button>
            </div>
            <div ref={historyPane} className="min-h-0 min-w-0 flex-1 overflow-auto">
              {scope === "branch" && branchHistory.loading ? (
                <p role="status" className="p-3 text-[12px] text-text-3">
                  {msg("正在读取分支与提交…")}
                </p>
              ) : scope === "branch" && branchHistory.error ? (
                <div role="alert" className="p-3 text-[12px] text-red">
                  {msg("无法读取代码历史：{0}", branchHistory.error)}
                  <Button onClick={branchHistory.refresh}>{msg("重试")}</Button>
                </div>
              ) : (
                <CommitGraph
                  commits={commits}
                  branches={history.branches}
                  primaryHead={branch?.hash ?? null}
                  selected={selected}
                  onSelect={select}
                />
              )}
            </div>
            <p className="min-w-0 shrink-0 truncate border-t border-line-1 px-3 py-2 text-[11px] text-text-4">
              {msg("最近 {0} 条提交 · 虚线表示更早的父提交", commits.length)}
            </p>
          </section>
          <section aria-label={msg("提交改动")} className="flex min-h-0 min-w-0 flex-col">
            {!commit && selected && !branchHistory.loading && (
              <div className="shrink-0 border-b border-line-1 p-3">
                <h2 className="min-w-0 truncate text-[13px] font-medium">{branch?.name}</h2>
                <p className="min-w-0 truncate font-mono text-[11px] text-text-3">
                  {selected.slice(0, 10)}
                </p>
                <p className="mt-1 text-[11px] text-text-3">
                  {msg("此分支的最新提交不在已加载的历史范围内。")}
                </p>
              </div>
            )}
            {commit && (
              <div className="shrink-0 border-b border-line-1 p-3">
                <h2 className="min-w-0 truncate text-[13px] font-medium" title={commit.subject}>
                  {commit.subject}
                </h2>
                <p
                  className="mt-1 min-w-0 truncate font-mono text-[11px] text-text-3"
                  title={commit.hash}
                >
                  {commit.hash.slice(0, 10)} · {commit.author} · {commit.at.slice(0, 10)}
                </p>
                {commit.parents.length > 1 && (
                  <p className="mt-1 min-w-0 truncate text-[11px] text-text-3">
                    {msg("合并提交 · 相对第一个父提交")}
                  </p>
                )}
              </div>
            )}
            {related.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => s.open({ kind: "task", id: task.id, tab: "detail" })}
                className="mt-1 flex h-[var(--row)] max-w-full min-w-0 cursor-pointer items-center rounded px-1 text-[12px] text-purple hover:bg-hover"
              >
                <span className="min-w-0 truncate">{msg("关联任务：{0}", task.title)}</span>
              </button>
            ))}
            {changes.loading ? (
              <p role="status" className="p-4 text-[12px] text-text-3">
                {msg("正在读取改动…")}
              </p>
            ) : changes.error ? (
              <div role="alert" className="p-4 text-[12px] text-red">
                {msg("无法读取提交改动：{0}", changes.error)}
                <Button onClick={changes.refresh}>{msg("重试")}</Button>
              </div>
            ) : changes.files.length === 0 ? (
              <p className="p-4 text-[12px] text-text-3">{msg("此提交没有文件改动。")}</p>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div
                  role="list"
                  aria-label={msg("改动文件")}
                  className="border-b border-line-1 py-1"
                >
                  {changes.files.map((change) => (
                    <div key={change.path} role="listitem">
                      <button
                        type="button"
                        aria-pressed={change.path === file?.path}
                        onClick={() => setPath(change.path)}
                        title={
                          change.previousPath
                            ? `${change.previousPath} → ${change.path}`
                            : change.path
                        }
                        className={cn(
                          "flex h-[var(--row)] w-full min-w-0 cursor-pointer items-center gap-2 px-3 text-left text-[12px]",
                          change.path === file?.path ? "bg-purple-bg" : "hover:bg-hover",
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate font-mono">{change.path}</span>
                        <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-green">
                          +{change.additions}
                        </span>
                        <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-red">
                          −{change.deletions}
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
                {file && (
                  <div className="p-3">
                    <div className="mb-2 min-w-0 truncate text-[11px] text-text-3">
                      {file.previousPath
                        ? msg("原路径：{0}", file.previousPath)
                        : file.status === "deleted"
                          ? msg("已删除文件")
                          : file.status === "added"
                            ? msg("新增文件")
                            : msg("文件改动")}
                    </div>
                    {file.binary ? (
                      <p className="text-[12px] text-text-3">
                        {msg("二进制文件发生变化，无法显示文本差异。")}
                      </p>
                    ) : (
                      <DiffView key={`${selected}:${file.path}`} files={[file]} />
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
