// Interaction reference: Multica 00e24a8 packages/views/skills/components/skill-detail-page.tsx.
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal, Select, TextInput, Textarea } from "@mantine/core";
import type { SkillFileEdit, SkillLibraryEntry, SkillUpdatePreview } from "@align/contracts";
import { Button, Segment } from "../../components/primitives.js";
import { Markdown } from "../../components/markdown.js";
import { msg } from "../../lib/i18n.js";
import {
  useSkillFile,
  useSkillEditorDraft,
  useSkillLibraryActions,
  useStore,
} from "../../store.js";
import { SkillFileTree } from "./file-tree.js";
import { SkillUpdateReview } from "./update-review.js";
import { skillSourceLabel } from "./source-label.js";

export function SkillDetail({ item, onBack }: { item: SkillLibraryEntry; onBack: () => void }) {
  const store = useStore(),
    actions = useSkillLibraryActions();
  const revision = item.lock.revision ?? item.lock.sha;
  const { draft: editorDraft, setDraft: setEditorDraft } = useSkillEditorDraft(item.name, revision);
  const base = editorDraft.baseRevision,
    changes = editorDraft.changes;
  const setBase = useCallback(
    (value: string) => setEditorDraft((draft) => ({ ...draft, baseRevision: value })),
    [setEditorDraft],
  );
  const setChanges = (value: typeof changes | ((current: typeof changes) => typeof changes)) =>
    setEditorDraft((draft) => ({
      ...draft,
      changes: typeof value === "function" ? value(draft.changes) : value,
    }));
  const [path, setPath] = useState("SKILL.md"),
    [tab, setTab] = useState<"overview" | "files" | "history">("overview"),
    [mode, setMode] = useState<"preview" | "raw">("preview");
  const [newPath, setNewPath] = useState(""),
    [rename, setRename] = useState(""),
    [error, setError] = useState<string | null>(null),
    [preview, setPreview] = useState<SkillUpdatePreview | null>(null),
    [leaving, setLeaving] = useState(false),
    [deleting, setDeleting] = useState(false),
    [history, setHistory] = useState<string | null>(null),
    [historyPath, setHistoryPath] = useState("SKILL.md");
  const dirty = Object.keys(changes).length > 0,
    dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const paths = [...new Set([...item.files, ...Object.keys(changes)])]
    .filter((p) => changes[p]?.op !== "delete")
    .sort();
  const file = useSkillFile(
    item.files.includes(path) ? { name: item.name, path, revision: base } : null,
  );
  const historical = useSkillFile(
    history ? { name: item.name, path: historyPath, revision: history } : null,
  );
  const currentHistory = useSkillFile(
    history ? { name: item.name, path: historyPath, revision } : null,
  );
  const draft = changes[path],
    content = draft?.op === "put" ? draft.content : (file.data?.content ?? "");
  const conflict = base !== revision && dirty;
  useEffect(() => {
    if (!dirty && base !== revision) {
      setBase(revision);
      if (!item.files.includes(path)) setPath("SKILL.md");
    }
  }, [base, revision, dirty, item.files, path, setBase]);
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, []);
  const perform = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const review = async (edits?: readonly SkillFileEdit[]) =>
    perform(async () => {
      setPreview(
        await actions.preview.mutateAsync({
          name: item.name,
          expectedRevision: base,
          ...(edits ? { edits } : {}),
        }),
      );
    });
  const saved = () => {
    if (
      rename.trim() &&
      preview?.files.some((file) => file.path === rename.trim() && file.kind === "added")
    )
      setPath(rename.trim());
    setRename("");
    setChanges({});
    setPreview(null);
    setError(null);
  };
  const selectedHistory = item.history?.find((entry) => (entry.revision ?? entry.sha) === history);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-line-1 px-5 py-3">
        <Button variant="ghost" onClick={() => (dirty ? setLeaving(true) : onBack())}>
          {msg("返回 Skills")}
        </Button>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.name}</span>
        <Segment
          value={tab}
          onChange={setTab}
          items={[
            { value: "overview", label: msg("概览") },
            { value: "files", label: msg("文件") },
            { value: "history", label: msg("历史") },
          ]}
        />
      </div>
      {error && (
        <p role="alert" className="px-5 py-2 text-sm text-red">
          {error}
        </p>
      )}
      {conflict && (
        <p role="alert" className="px-5 py-2 text-sm text-red">
          {msg("库中已有新版本。你的草稿仍保留；请先放弃草稿并载入新版本，或复制内容后重新编辑。")}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto p-5">
        {tab === "overview" && (
          <div className="mx-auto flex max-w-[760px] min-w-0 flex-col gap-4">
            <p className="text-sm text-text-2">{item.description}</p>
            <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs">
              <dt>{msg("来源")}</dt>
              <dd className="min-w-0 truncate" title={skillSourceLabel(item.lock.source)}>
                {skillSourceLabel(item.lock.source)}
              </dd>
              <dt>{msg("内容版本")}</dt>
              <dd className="min-w-0 truncate font-mono" title={revision}>
                {revision}
              </dd>
              {item.lock.sourceCommit && (
                <>
                  <dt>{msg("上游提交")}</dt>
                  <dd className="min-w-0 truncate font-mono">{item.lock.sourceCommit}</dd>
                </>
              )}
              <dt>{msg("本地状态")}</dt>
              <dd>{item.lock.modifiedFromRevision ? msg("已本地修改") : msg("已固定版本")}</dd>
              <dt>{msg("文件")}</dt>
              <dd>{item.files.length}</dd>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  setTab("files");
                  setMode("raw");
                }}
              >
                {msg("编辑文件")}
              </Button>
              <Button
                disabled={
                  dirty ||
                  actions.preview.isPending ||
                  item.lock.source.kind === "manual" ||
                  item.lock.source.kind === "runtime"
                }
                onClick={() => void review()}
              >
                {msg("检查来源更新")}
              </Button>
              <Button variant="ghost" disabled={dirty} onClick={() => setDeleting(true)}>
                {msg("删除 Skill")}
              </Button>
            </div>
            <div className="border-t border-line-1 pt-3">
              <p className="mb-2 min-w-0 truncate text-sm font-medium">{msg("关联到 Agent")}</p>
              <p className="mb-2 text-xs text-text-3">
                {(
                  item.bindings?.map((binding) =>
                    binding.repoRoot === store.project?.repoRoot
                      ? binding.agentName
                      : `${binding.agentName} · ${binding.repoRoot}`,
                  ) ??
                  item.boundAgentIds.map(
                    (id) => store.agents.find((agent) => agent.id === id)?.name ?? id,
                  )
                ).join("、") || msg("尚未关联")}
              </p>
              <Select
                aria-label={msg("选择 Agent")}
                placeholder={msg("选择 Agent")}
                value={null}
                data={store.agents
                  .filter((agent) => !agent.archived)
                  .map((agent) => ({ value: agent.id, label: agent.name }))}
                disabled={actions.bind.isPending}
                onChange={(id) =>
                  id &&
                  void perform(async () => {
                    await actions.bind.mutateAsync({ name: item.name, sha: revision, agentId: id });
                  })
                }
              />
            </div>
          </div>
        )}
        {tab === "files" && (
          <div className="flex min-h-[420px] min-w-0 gap-3 max-md:flex-col">
            <div className="w-56 shrink-0 space-y-3 max-md:w-full">
              <SkillFileTree
                paths={paths}
                selected={path}
                onSelect={(value) => {
                  setPath(value);
                  setRename("");
                }}
              />
              <TextInput
                aria-label={msg("新文件路径")}
                placeholder={msg("例如 scripts/check.sh")}
                value={newPath}
                onChange={(e) => setNewPath(e.currentTarget.value)}
              />
              <Button
                size="xs"
                disabled={!newPath.trim() || Boolean(preview)}
                onClick={() => {
                  const value = newPath.trim();
                  if (paths.includes(value)) {
                    setError(msg("这个文件已经存在"));
                    return;
                  }
                  setChanges((values) => ({
                    ...values,
                    [value]: { op: "put", path: value, content: "" },
                  }));
                  setPath(value);
                  setNewPath("");
                  setMode("raw");
                }}
              >
                {msg("新增支持文件")}
              </Button>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-xs" title={path}>
                  {path}
                </span>
                <Segment
                  value={mode}
                  onChange={setMode}
                  items={[
                    { value: "preview", label: msg("预览") },
                    { value: "raw", label: msg("编辑") },
                  ]}
                />
                {path !== "SKILL.md" && (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={Boolean(preview)}
                    onClick={() => {
                      setChanges((values) => ({ ...values, [path]: { op: "delete", path } }));
                      setPath("SKILL.md");
                    }}
                  >
                    {msg("删除文件")}
                  </Button>
                )}
              </div>
              {file.isFetching && <p role="status">{msg("加载中…")}</p>}
              {file.error && (
                <p role="alert" className="text-sm text-red">
                  {file.error.message}
                </p>
              )}
              {file.data?.encoding === "binary" ? (
                <p className="text-sm text-text-3">
                  {msg("二进制文件，仅显示元数据")} · {file.data.byteLength}
                </p>
              ) : mode === "preview" && /\.md$/i.test(path) ? (
                <div className="rounded-md border border-line-1 p-4">
                  <Markdown content={content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")} />
                </div>
              ) : (
                <Textarea
                  aria-label={msg("编辑 Skill 文件")}
                  value={content}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setChanges((values) => ({
                      ...values,
                      [path]: { op: "put", path, content: value },
                    }));
                  }}
                  disabled={Boolean(preview) || file.isFetching || Boolean(file.error)}
                  autosize
                  minRows={16}
                  styles={{ input: { fontFamily: "var(--font-mono)" } }}
                />
              )}{" "}
              {path !== "SKILL.md" && (
                <div className="flex min-w-0 gap-2">
                  <TextInput
                    className="min-w-0 flex-1"
                    aria-label={msg("重命名文件为")}
                    value={rename}
                    onChange={(e) => setRename(e.currentTarget.value)}
                    placeholder={path}
                  />
                  <Button
                    size="xs"
                    disabled={dirty || !rename.trim() || Boolean(preview)}
                    onClick={() => void review([{ op: "move", from: path, path: rename.trim() }])}
                  >
                    {msg("重命名文件")}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
        {tab === "history" && (
          <div className="mx-auto flex max-w-[1000px] min-w-0 flex-col gap-3">
            <Select
              label={msg("历史版本")}
              value={history}
              onChange={(value) => {
                setHistory(value);
                setHistoryPath("SKILL.md");
              }}
              data={(item.history ?? []).map((entry) => ({
                value: entry.revision ?? entry.sha,
                label: `${entry.at} · ${(entry.revision ?? entry.sha).slice(0, 12)}`,
              }))}
            />
            {!item.history?.length && <p className="text-sm text-text-3">{msg("尚无历史版本")}</p>}
            {history && (
              <>
                <Select
                  label={msg("比较文件")}
                  value={historyPath}
                  onChange={(value) => value && setHistoryPath(value)}
                  data={[...new Set([...(selectedHistory?.files ?? []), ...item.files])].map(
                    (value) => ({ value, label: value }),
                  )}
                />
                <div className="grid min-w-0 grid-cols-2 gap-2">
                  {[
                    {
                      label: msg("历史内容"),
                      query: historical,
                      exists: (selectedHistory?.files ?? []).includes(historyPath),
                    },
                    {
                      label: msg("当前内容"),
                      query: currentHistory,
                      exists: item.files.includes(historyPath),
                    },
                  ].map(({ label, query, exists }) => (
                    <div key={label} className="min-w-0">
                      <p className="mb-2 min-w-0 truncate text-xs text-text-3">{label}</p>
                      <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line-1 p-3 font-mono text-xs">
                        {!exists
                          ? "—"
                          : query.isPending
                            ? msg("加载中…")
                            : query.error
                              ? query.error.message
                              : query.data?.encoding === "binary"
                                ? msg("二进制文件，仅显示元数据")
                                : query.data?.content}
                      </pre>
                    </div>
                  ))}
                </div>
                <Button
                  disabled={dirty || actions.rollback.isPending}
                  onClick={() =>
                    void perform(async () => {
                      await actions.rollback.mutateAsync({
                        name: item.name,
                        sha: history,
                        expectedSha: revision,
                      });
                      setHistory(null);
                    })
                  }
                >
                  {msg("回滚到这个版本")}
                </Button>
              </>
            )}
          </div>
        )}
        {preview && (
          <div className="mx-auto mt-4 max-w-[1000px]">
            <SkillUpdateReview
              preview={preview}
              onCancel={() => setPreview(null)}
              onApplied={saved}
            />
          </div>
        )}
      </div>
      {dirty && (
        <div className="flex min-w-0 items-center gap-2 border-t border-line-1 bg-panel px-5 py-3">
          <span className="min-w-0 flex-1 truncate text-sm">
            {msg("{0} 个文件有未保存修改", Object.keys(changes).length)}
          </span>
          <Button
            variant="ghost"
            onClick={() => {
              setChanges({});
              setPreview(null);
              setBase(revision);
            }}
          >
            {msg("放弃修改")}
          </Button>
          <Button
            variant="primary"
            disabled={conflict || actions.preview.isPending || Boolean(preview)}
            onClick={() => void review(Object.values(changes))}
          >
            {msg("预览并保存")}
          </Button>
        </div>
      )}
      <Modal
        opened={leaving}
        onClose={() => setLeaving(false)}
        title={msg("保留未保存修改")}
        centered
      >
        <p className="mb-4 text-sm">{msg("这个 Skill 还有未保存修改。返回编辑，或放弃后离开。")}</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setLeaving(false)}>{msg("继续编辑")}</Button>
          <Button
            variant="ghost"
            onClick={() => {
              setChanges({});
              onBack();
            }}
          >
            {msg("放弃并离开")}
          </Button>
        </div>
      </Modal>
      <Modal
        opened={deleting}
        onClose={() => setDeleting(false)}
        title={msg("删除 Skill")}
        centered
      >
        <p className="mb-4 text-sm">
          {msg("删除用户库中的这个 Skill。仍有关联的 Agent 时，Host 会保留它并指出关联。")}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleting(false)}>
            {msg("取消")}
          </Button>
          <Button
            disabled={actions.remove.isPending}
            onClick={() =>
              void perform(async () => {
                const result = await actions.remove.mutateAsync({
                  name: item.name,
                  expectedRevision: revision,
                });
                if (result.boundAgentIds.length) {
                  setDeleting(false);
                  throw new Error(msg("请先解绑这些 Agent：{0}", result.boundAgentIds.join("、")));
                }
                onBack();
              })
            }
          >
            {msg("确认删除")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
