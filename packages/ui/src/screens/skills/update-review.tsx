import { useState } from "react";
import { Select } from "@mantine/core";
import type { SkillUpdatePreview } from "@align/contracts";
import { Button } from "../../components/primitives.js";
import { useSkillFile, useSkillLibraryActions } from "../../store.js";
import { msg } from "../../lib/i18n.js";

/** Reads the exact persisted candidate and base, never a moving source URL. */
export function SkillUpdateReview({
  preview,
  onApplied,
  onCancel,
}: {
  preview: SkillUpdatePreview;
  onApplied: () => void;
  onCancel: () => void;
}) {
  const [path, setPath] = useState(preview.files[0]?.path ?? "SKILL.md"),
    actions = useSkillLibraryActions();
  const change = preview.files.find((file) => file.path === path);
  const before = useSkillFile(
    change?.kind !== "added"
      ? { name: preview.name, path, revision: preview.baseRevision ?? preview.currentSha }
      : null,
  );
  const after = useSkillFile(
    change?.kind !== "removed"
      ? { name: preview.name, path, ...(preview.previewId ? { previewId: preview.previewId } : {}) }
      : null,
  );
  return (
    <section
      aria-label={msg("Skill 更新预览")}
      className="flex min-h-0 min-w-0 flex-col gap-3 rounded-lg border border-line-1 bg-panel p-3"
    >
      <div className="flex min-w-0 items-center gap-2">
        <p className="min-w-0 flex-1 truncate font-medium">
          {msg("确认文件变化")} · {preview.name}
        </p>
        <span className="shrink-0 whitespace-nowrap text-xs text-text-3">
          {msg("{0} 个文件", preview.files.length)}
        </span>
      </div>
      <Select
        aria-label={msg("比较文件")}
        value={path}
        onChange={(value) => value && setPath(value)}
        data={preview.files.map((file) => ({
          value: file.path,
          label: `${file.kind === "added" ? "+" : file.kind === "removed" ? "−" : "~"} ${file.path}`,
        }))}
      />
      {preview.files.length ? (
        <div className="grid min-w-0 grid-cols-2 gap-2">
          {[
            { query: before, absent: change?.kind === "added", label: msg("修改前") },
            { query: after, absent: change?.kind === "removed", label: msg("修改后") },
          ].map(({ query, absent, label }) => (
            <div key={label} className="min-w-0">
              <p className="mb-1 min-w-0 truncate text-xs text-text-3">{label}</p>
              <pre
                aria-label={label}
                className="max-h-72 min-h-24 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line-1 p-2 font-mono text-xs"
              >
                {absent
                  ? "—"
                  : query.isPending
                    ? msg("加载中…")
                    : query.error
                      ? query.error.message
                      : query.data.encoding === "binary"
                        ? msg("二进制文件，仅显示元数据")
                        : query.data.content}
              </pre>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-text-3">{msg("没有文件变化")}</p>
      )}
      {actions.apply.error && (
        <p role="alert" className="text-sm text-red">
          {actions.apply.error.message}
        </p>
      )}
      <p className="text-xs text-text-3">
        {msg("保存不会自动升级其他 Agent 的固定版本；更新后可明确重新关联。")}
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={actions.apply.isPending} onClick={onCancel}>
          {msg("取消")}
        </Button>
        <Button
          variant="primary"
          disabled={actions.apply.isPending || Boolean(before.error || after.error)}
          onClick={() =>
            void actions.apply
              .mutateAsync({
                name: preview.name,
                sha: preview.nextRevision ?? preview.nextSha,
                ...(preview.previewId ? { previewId: preview.previewId } : {}),
                ...(preview.baseRevision ? { expectedRevision: preview.baseRevision } : {}),
              })
              .then(onApplied)
              .catch(() => undefined)
          }
        >
          {msg("应用更新")}
        </Button>
      </div>
    </section>
  );
}
