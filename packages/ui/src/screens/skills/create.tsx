// Interaction reference: Multica 00e24a8 packages/views/skills/components/create-skill-dialog.tsx.
import { Modal, Select, TextInput, Textarea, Checkbox } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import type { SkillAddInput, SkillUpdatePreview } from "@align/contracts";
import { Button } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import {
  useRuntimeSkills,
  useRuntimeInventory,
  useSkillLibrary,
  useSkillLibraryActions,
  useStore,
} from "../../store.js";
import { SkillUpdateReview } from "./update-review.js";

export function CreateSkill({
  onClose,
  onCreated,
  initialMethod,
}: {
  onClose: () => void;
  onCreated: (name: string) => void;
  initialMethod?: "runtime";
}) {
  const store = useStore(),
    runtimeInventory = useRuntimeInventory(),
    actions = useSkillLibraryActions(),
    library = useSkillLibrary();
  const [method, setMethod] = useState<"manual" | "local" | "url" | "runtime" | null>(
      initialMethod ?? null,
    ),
    [name, setName] = useState(""),
    [description, setDescription] = useState(""),
    [body, setBody] = useState("");
  const [path, setPath] = useState(""),
    [localKind, setLocalKind] = useState<"local" | "archive">("local"),
    [urlKind, setUrlKind] = useState<"url" | "git">("url"),
    [ref, setRef] = useState(""),
    [subdir, setSubdir] = useState("");
  const [runtime, setRuntime] = useState<string | null>(
      initialMethod === "runtime"
        ? (store.runtimes.find((item) => item.status === "ready")?.id ??
            store.runtimes[0]?.id ??
            null)
        : null,
    ),
    native = useRuntimeSkills(method === "runtime" ? runtime : null),
    [selected, setSelected] = useState<string[]>([]),
    [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [results, setResults] = useState<
      { name: string; ok: boolean; reason?: string; source?: SkillAddInput; skipped?: boolean }[]
    >([]),
    cancelled = useRef(false);
  const [replace, setReplace] = useState<string | null>(null),
    [preview, setPreview] = useState<SkillUpdatePreview | null>(null);
  const runtimeIds = store.runtimes.map((item) => item.id).join("\n");
  useEffect(() => {
    if (method === "runtime")
      setRuntime(
        (current) =>
          current ??
          store.runtimes.find((item) => item.status === "ready")?.id ??
          store.runtimes[0]?.id ??
          null,
      );
  }, [method, runtimeIds]);
  const source = (): SkillAddInput => {
    if (method === "manual")
      return {
        kind: "manual",
        files: [
          {
            op: "put",
            path: "SKILL.md",
            content: `---\nname: ${JSON.stringify(name.trim())}\ndescription: ${JSON.stringify(description.trim())}\n---\n\n${body}\n`,
          },
        ],
      };
    if (method === "local") return { kind: localKind, path: path.trim() };
    return urlKind === "git"
      ? {
          kind: "git",
          url: path.trim(),
          ...(ref.trim() ? { ref: ref.trim() } : {}),
          ...(subdir.trim() ? { subdir: subdir.trim() } : {}),
        }
      : { kind: "url", url: path.trim(), ...(subdir.trim() ? { subdir: subdir.trim() } : {}) };
  };
  const submit = async () => {
    setBusy(true);
    setError(null);
    cancelled.current = false;
    try {
      if (method === "runtime") {
        if (!native.data || !store.project) return;
        setResults([]);
        for (const item of native.data.items.filter((item) => selected.includes(item.id))) {
          if (cancelled.current) break;
          const input: SkillAddInput = {
            kind: "runtime",
            runtimeId: runtime!,
            inventoryId: native.data.inventoryId,
            itemId: item.id,
            expectedRepoRoot: store.project.repoRoot,
            ...(selected.length === 1 && name.trim() ? { name: name.trim() } : {}),
          };
          try {
            const response = await actions.add.mutateAsync(input);
            setResults((values) => [...values, { name: response.item.name, ok: true }]);
          } catch (cause) {
            setResults((values) => [
              ...values,
              {
                name: input.name ?? item.name,
                ok: false,
                source: input,
                reason: cause instanceof Error ? cause.message : String(cause),
              },
            ]);
          }
        }
      } else if (method === "manual")
        onCreated((await actions.add.mutateAsync(source())).item.name);
      else setPreview(await actions.preview.mutateAsync({ name: "", source: source() }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const methods = [
    {
      id: "manual" as const,
      title: msg("手工创建"),
      hint: msg("写下名称、用途和指令，再添加支持文件。"),
    },
    {
      id: "local" as const,
      title: msg("本地目录或压缩包"),
      hint: msg("导入包含 SKILL.md 的目录、.zip 或 .skill 文件。"),
    },
    {
      id: "url" as const,
      title: msg("从 URL 导入"),
      hint: msg("支持 GitHub、Skills.sh、ClawHub，也可指定 Git 地址与版本。"),
    },
    {
      id: "runtime" as const,
      title: msg("从已安装的 CLI 复制"),
      hint: msg("查看本机原生 Skills，复制到用户库并保留原文件。"),
    },
  ];
  return (
    <Modal
      opened
      onClose={() => {
        cancelled.current = true;
        if (!busy) onClose();
      }}
      title={initialMethod === "runtime" ? msg("扫描本机 Skills") : msg("添加 Skill")}
      centered
      size="lg"
    >
      <div className="flex min-w-0 flex-col gap-4">
        {!method ? (
          methods.map((item) => (
            <button
              key={item.id}
              type="button"
              className="rounded-lg border border-line-1 p-3 text-left hover:bg-hover"
              onClick={() => {
                setMethod(item.id);
                setPath("");
                setError(null);
              }}
            >
              <span className="block min-w-0 truncate text-sm font-medium">{item.title}</span>
              <span className="mt-1 block text-xs text-text-3">{item.hint}</span>
            </button>
          ))
        ) : (
          <>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setMethod(null);
                setPreview(null);
                setError(null);
              }}
            >
              {msg("返回导入方式")}
            </Button>
            {method === "manual" && (
              <>
                <TextInput
                  label={msg("Skill 名称")}
                  value={name}
                  onChange={(e) => setName(e.currentTarget.value)}
                />
                <Textarea
                  label={msg("Skill 用途")}
                  value={description}
                  onChange={(e) => setDescription(e.currentTarget.value)}
                />
                <Textarea
                  label={msg("Skill 指令")}
                  minRows={5}
                  autosize
                  value={body}
                  onChange={(e) => setBody(e.currentTarget.value)}
                />
              </>
            )}
            {method === "local" && (
              <>
                <Select
                  label={msg("本地来源")}
                  value={localKind}
                  onChange={(value) => {
                    setLocalKind(value === "archive" ? "archive" : "local");
                    setPath("");
                  }}
                  data={[
                    { value: "local", label: msg("本地目录") },
                    { value: "archive", label: msg("压缩包") },
                  ]}
                />
                <TextInput
                  label={localKind === "local" ? msg("Skill 本地目录") : msg("Skill 压缩包路径")}
                  value={path}
                  onChange={(e) => setPath(e.currentTarget.value)}
                />
                <Button
                  variant="secondary"
                  onClick={() =>
                    void (
                      localKind === "local" ? store.pickDirectory() : actions.pickArchive()
                    ).then((value) => value && setPath(value))
                  }
                >
                  {localKind === "local" ? msg("选择目录") : msg("选择压缩包")}
                </Button>
              </>
            )}
            {method === "url" && (
              <>
                <Select
                  label={msg("地址类型")}
                  value={urlKind}
                  onChange={(value) => setUrlKind(value === "git" ? "git" : "url")}
                  data={[
                    { value: "url", label: "GitHub / Skills.sh / ClawHub" },
                    { value: "git", label: msg("Git URL") },
                  ]}
                />
                <TextInput
                  label={msg("Skill 来源 URL")}
                  value={path}
                  onChange={(e) => setPath(e.currentTarget.value)}
                />
                {urlKind === "git" && (
                  <TextInput
                    label={msg("Git ref")}
                    value={ref}
                    onChange={(e) => setRef(e.currentTarget.value)}
                  />
                )}
                <TextInput
                  label={msg("Skill 子目录（可选）")}
                  description={msg("仓库含多个 Skill 时，填写要导入的目录。")}
                  value={subdir}
                  onChange={(e) => setSubdir(e.currentTarget.value)}
                />
              </>
            )}
            {method === "runtime" && (
              <>
                {runtimeInventory.isPending && <p role="status">{msg("正在扫描本机配置…")}</p>}
                {runtimeInventory.error && (
                  <p role="alert" className="text-sm text-red">
                    {msg("扫描失败，请重试")}
                  </p>
                )}
                <Select
                  label={msg("选择 CLI")}
                  value={runtime}
                  onChange={(value) => {
                    setRuntime(value);
                    setSelected([]);
                    setResults([]);
                  }}
                  data={store.runtimes.map((item) => ({ value: item.id, label: item.name }))}
                />
                <div className="flex gap-2">
                  <TextInput
                    className="min-w-0 flex-1"
                    aria-label={msg("搜索原生 Skill")}
                    value={search}
                    onChange={(e) => setSearch(e.currentTarget.value)}
                  />
                  <Button
                    variant="secondary"
                    disabled={
                      runtimeInventory.isPending ||
                      (!runtime && !runtimeInventory.error) ||
                      native.isFetching
                    }
                    onClick={() => {
                      if (runtimeInventory.error) void runtimeInventory.refetch();
                      else void native.refetch();
                    }}
                  >
                    {msg("重新扫描")}
                  </Button>
                </div>
                {native.isFetching && <p role="status">{msg("加载中…")}</p>}
                {native.error && (
                  <p role="alert" className="text-sm text-red">
                    {native.error.message}
                  </p>
                )}
                {native.data?.warnings.map((warning) => (
                  <p key={warning} className="text-xs text-text-3">
                    {warning}
                  </p>
                ))}
                <div className="max-h-64 space-y-2 overflow-auto">
                  {native.data?.items
                    .filter((item) =>
                      `${item.name} ${item.description}`
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                    )
                    .map((item) => (
                      <div key={item.id} className="rounded-md border border-line-1 p-2">
                        <Checkbox
                          label={item.name}
                          checked={selected.includes(item.id)}
                          disabled={busy}
                          onChange={() =>
                            setSelected((values) =>
                              values.includes(item.id)
                                ? values.filter((id) => id !== item.id)
                                : [...values, item.id],
                            )
                          }
                        />
                        <p className="mt-1 text-xs text-text-3">{item.description}</p>
                        <p
                          className="mt-1 min-w-0 truncate font-mono text-xs text-text-3"
                          title={item.path}
                        >
                          {item.path}
                        </p>
                      </div>
                    ))}
                </div>
                {native.data?.items.length === 0 && (
                  <p role="status" className="text-sm text-text-3">
                    {msg("这个 CLI 没有发现可复制的 Skill。")}
                  </p>
                )}
                {selected.length === 1 && (
                  <TextInput
                    label={msg("复制后名称（可选）")}
                    value={name}
                    onChange={(e) => setName(e.currentTarget.value)}
                  />
                )}
                {results.map((result, index) => (
                  <div
                    key={`${result.name}:${index}`}
                    className="flex min-w-0 flex-wrap items-center gap-2"
                  >
                    <p
                      role={result.ok || result.skipped ? "status" : "alert"}
                      className="min-w-0 flex-1 text-xs"
                    >
                      {result.name} ·{" "}
                      {result.skipped
                        ? msg("已跳过")
                        : result.ok
                          ? msg("已复制到用户库")
                          : result.reason}
                    </p>
                    {!result.ok && !result.skipped && result.source && (
                      <>
                        <Button
                          size="xs"
                          disabled={busy || actions.preview.isPending || Boolean(preview)}
                          onClick={() => {
                            const existing = library.data?.items.find(
                              (item) => item.name === result.name,
                            );
                            void actions.preview
                              .mutateAsync({
                                name: existing?.name ?? "",
                                source: result.source!,
                                ...(existing
                                  ? {
                                      expectedRevision: existing.lock.revision ?? existing.lock.sha,
                                    }
                                  : {}),
                              })
                              .then(setPreview)
                              .catch((cause) => setError(String(cause)));
                          }}
                        >
                          {msg("查看差异")}
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={busy}
                          onClick={() =>
                            setResults((values) =>
                              values.map((value, i) =>
                                i === index ? { ...value, skipped: true } : value,
                              ),
                            )
                          }
                        >
                          {msg("跳过")}
                        </Button>
                      </>
                    )}
                  </div>
                ))}
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-red">
                {error}
              </p>
            )}
            {error && method !== "runtime" && (
              <div className="flex min-w-0 items-end gap-2">
                <Select
                  className="min-w-0 flex-1"
                  label={msg("更新已有 Skill")}
                  value={replace}
                  onChange={setReplace}
                  data={(library.data?.items ?? []).map((item) => ({
                    value: item.name,
                    label: item.name,
                  }))}
                />
                <Button
                  disabled={!replace || actions.preview.isPending}
                  onClick={() => {
                    const current = library.data?.items.find((item) => item.name === replace);
                    if (current)
                      void actions.preview
                        .mutateAsync({
                          name: current.name,
                          expectedRevision: current.lock.revision ?? current.lock.sha,
                          source: source(),
                        })
                        .then(setPreview)
                        .catch((cause) => setError(String(cause)));
                  }}
                >
                  {msg("查看差异")}
                </Button>
              </div>
            )}
            {preview && (
              <SkillUpdateReview
                preview={preview}
                onCancel={() => setPreview(null)}
                onApplied={() => onCreated(preview.name)}
              />
            )}
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => (busy ? (cancelled.current = true) : onClose())}
              >
                {busy ? msg("停止后续导入") : msg("取消")}
              </Button>
              <Button
                variant="primary"
                disabled={
                  busy ||
                  Boolean(preview) ||
                  (method === "manual"
                    ? !name.trim() || !description.trim()
                    : method === "runtime"
                      ? selected.length === 0 || native.isFetching
                      : !path.trim())
                }
                onClick={() => void submit()}
              >
                {busy ? msg("导入中…") : method === "manual" ? msg("创建") : msg("导入")}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
