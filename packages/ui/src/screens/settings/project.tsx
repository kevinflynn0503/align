import { Select, Textarea, TextInput } from "@mantine/core";
import { useState } from "react";

import { Segment } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";

import { ROW } from "./row.js";

export { ROW };

/** The three ways a Run's branch can land on the base branch (32 §9). */
const MERGE_STRATEGIES = [
  { value: "ff" as const, label: "快进" },
  { value: "merge" as const, label: "合并提交" },
  { value: "squash" as const, label: "压缩提交" },
];

/** Click to edit in place; Enter or blur writes, Escape abandons. */
export function Editable({
  value,
  onSave,
  mono = false,
  placeholder,
}: {
  value: string;
  onSave: (v: string) => void;
  mono?: boolean;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(value)}
        className={`-mr-2 rounded-md px-2 py-1 text-right text-text-2 hover:bg-hover ${mono ? "font-mono text-[11.5px]" : ""}`}
      >
        {value || <span className="text-text-4">{placeholder ?? msg("未设置")}</span>}
      </button>
    );
  }
  return (
    <TextInput
      size="xs"
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        if (draft !== value) onSave(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(null);
      }}
      styles={{
        input: { fontFamily: mono ? "var(--font-mono)" : undefined, minWidth: "min(260px, 48vw)" },
      }}
    />
  );
}

/**
 * The multi-line sibling of `Editable`: one entry per line. Collapsed it reads
 * as one truncated line; open it is a textarea that writes on blur, since
 * Enter is a new line here. Escape abandons.
 */
export function EditableLines({
  lines,
  onSave,
  placeholder,
  label,
}: {
  lines: readonly string[];
  onSave: (lines: string[]) => void;
  placeholder: string;
  label: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(lines.join("\n"))}
        className="-mr-2 min-w-0 max-w-[320px] truncate rounded-md px-2 py-1 text-right font-mono text-[11.5px] text-text-2 hover:bg-hover"
        title={lines.join("\n")}
      >
        {lines.length ? (
          lines.join(" · ")
        ) : (
          <span className="font-sans text-text-4">{msg("未设置")}</span>
        )}
      </button>
    );
  }
  return (
    <Textarea
      size="xs"
      autoFocus
      autosize
      minRows={2}
      maxRows={6}
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        const next = draft
          .split(/\r?\n/)
          .map((x) => x.trim())
          .filter(Boolean);
        if (next.join("\n") !== lines.join("\n")) onSave(next);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setDraft(null);
      }}
      styles={{
        input: { fontFamily: "var(--font-mono)", fontSize: 11.5, minWidth: "min(320px, 52vw)" },
      }}
    />
  );
}

/** Repository identity, branches and validation stay together. */
export function ProjectSettings() {
  const s = useStore();
  const p = s.project;
  if (!p) return null;
  return (
    <>
      <div className={ROW}>
        <span className="shrink-0">{msg("名称")}</span>
        <Editable value={p.name} onSave={(v) => s.updateProject({ name: v })} />
      </div>
      <div className={ROW}>
        <span className="shrink-0">{msg("仓库")}</span>
        <span className="min-w-0 truncate font-mono text-[11.5px] text-text-2" title={p.repoRoot}>
          {p.repoRoot}
        </span>
      </div>
      <div className={ROW}>
        <span className="shrink-0">{msg("远端")}</span>
        <span
          className="min-w-0 truncate font-mono text-[11.5px] text-text-2"
          title={p.remoteUrl ?? undefined}
        >
          {p.remoteUrl ?? <span className="font-sans text-text-4">{msg("没有 origin 远端")}</span>}
        </span>
      </div>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("基线分支")}</p>
          <p className="text-[11.5px] text-text-3">{msg("派发从它切出，审查通过后合并回它")}</p>
        </div>
        <Editable
          mono
          value={p.baseBranch ?? ""}
          placeholder="main"
          onSave={(v) => s.updateProject({ baseBranch: v.trim() })}
        />
      </div>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("合并策略")}</p>
          <p className="text-[11.5px] text-text-3">
            {msg("快进保持线性历史；压缩把一次执行收成一个提交")}
          </p>
        </div>
        <Segment
          value={p.mergeStrategy ?? "merge"}
          onChange={(v) => s.updateProject({ mergeStrategy: v })}
          items={MERGE_STRATEGIES.map((x) => ({ value: x.value, label: msg(x.label) }))}
        />
      </div>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("检查命令")}</p>
          <p className="text-[11.5px] text-text-3">
            {msg("Agent 完成后自动运行，结果进入审查；每行一条")}
          </p>
        </div>
        <EditableLines
          lines={p.checks}
          placeholder={"pnpm typecheck\npnpm test"}
          label={msg("检查命令")}
          onSave={(lines) => s.updateProject({ checks: lines })}
        />
      </div>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("工作区准备命令")}</p>
          <p className="text-[11.5px] text-text-3">
            {msg("新建工作区后、Agent 开始前依次运行；每行一条，例如 pnpm install")}
          </p>
        </div>
        <EditableLines
          lines={p.setup ?? []}
          placeholder={"pnpm install"}
          label={msg("工作区准备命令")}
          onSave={(lines) => s.updateProject({ setup: lines })}
        />
      </div>
    </>
  );
}

/** Agent defaults belong with Agent/CLI settings, not repository configuration. */
export function AgentProjectSettings() {
  const s = useStore();
  const p = s.project;
  const agents = s.agents.filter((agent) => !agent.archived);
  if (!p) return null;
  return (
    <>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("Agent 的语言")}</p>
          <p className="text-[11.5px] text-text-3">
            {msg("只影响提示词、工具说明和 Agent 回执；不会改变界面语言")}
          </p>
        </div>
        <Segment
          value={p.language}
          onChange={(v) => s.updateProject({ language: v })}
          items={[
            { value: "zh", label: "中文" },
            { value: "en", label: "English" },
          ]}
        />
      </div>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("总负责")}</p>
          <p className="text-[11.5px] text-text-3">
            {msg("读仓库、拆任务、提议工作树的那个 Agent")}
          </p>
        </div>
        <Select
          size="xs"
          w={220}
          placeholder={msg("选择 Agent")}
          value={p.coordinatorId}
          data={agents.map((a) => ({ value: a.id, label: `${a.name} · ${a.providerName}` }))}
          onChange={(v) => s.updateProject({ coordinatorId: v })}
          clearable
        />
      </div>
    </>
  );
}
