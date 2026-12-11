// Feature composition references Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7
// packages/views/agents/components/tabs/skills-tab.tsx; all effects use the Align store facade.
import { Checkbox } from "@mantine/core";
import { useRef, useState } from "react";
import type { NativeSkillRef } from "@align/contracts";
import { Button, SectionLabel } from "../../components/primitives.js";
import { useRuntimeSkills, useStore } from "../../store.js";
import { msg } from "../../lib/i18n.js";
const same = (a: NativeSkillRef, b: NativeSkillRef) =>
  a.runtimeId === b.runtimeId &&
  a.scopeId === b.scopeId &&
  a.root === b.root &&
  a.key === b.key &&
  a.plugin === b.plugin;
export function AgentNativeSkills({
  agentId,
  runtimeId,
  disabled,
}: {
  agentId: string;
  runtimeId: string;
  disabled: readonly NativeSkillRef[];
}) {
  const store = useStore(),
    query = useRuntimeSkills(runtimeId),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    scope = useRef(store.project?.repoRoot);
  scope.current = store.project?.repoRoot;
  const change = async (ref: NativeSkillRef, excluded: boolean) => {
    const root = scope.current;
    setBusy(true);
    setError(null);
    try {
      await store.updateAgent(agentId, {
        disabledRuntimeSkills: excluded
          ? [...disabled.filter((item) => !same(item, ref)), ref]
          : disabled.filter((item) => !same(item, ref)),
      });
    } catch (cause) {
      if (scope.current === root) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (scope.current === root) setBusy(false);
    }
  };
  const inventory = query.isSuccess && !query.isFetching ? query.data : undefined;
  const stale = inventory
    ? disabled.filter((ref) => !inventory.items.some((item) => same(item.ref, ref)))
    : [];
  return (
    <section
      aria-label={msg("CLI 原生 Skills")}
      className="flex min-w-0 flex-col gap-3 border-t border-line-1 pt-4"
    >
      <div className="flex min-w-0 items-center gap-2">
        <SectionLabel>{msg("CLI 原生 Skills")}</SectionLabel>
        <span className="flex-1" />
        <Button
          size="xs"
          variant="ghost"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {msg("刷新")}
        </Button>
        <Button size="xs" variant="secondary" onClick={() => store.go("skills")}>
          {msg("打开 Skill 用户库")}
        </Button>
      </div>
      <p className="text-xs text-text-3">
        {msg("原生文件保持只读。关闭只影响这个 Agent 的下一次运行，不修改 CLI 全局设置。")}
      </p>
      {query.isFetching && <p role="status">{msg("加载中…")}</p>}
      {(query.error || error) && (
        <p role="alert" className="text-xs text-red">
          {error ?? query.error?.message}
        </p>
      )}
      {!!query.data?.warnings.length && (
        <details className="text-xs text-text-3">
          <summary className="min-w-0 cursor-pointer truncate">
            {msg("部分来源未能读取（{0}）", query.data.warnings.length)}
          </summary>
          {query.data.warnings.map((warning) => (
            <p key={warning} className="mt-1 break-words font-mono">
              {warning}
            </p>
          ))}
        </details>
      )}
      {query.data?.items.map((item) => (
        <div key={item.id} className="rounded-md border border-line-1 p-2">
          <Checkbox
            label={item.name}
            checked={!disabled.some((ref) => same(ref, item.ref))}
            disabled={busy || (!item.canDisable && !disabled.some((ref) => same(ref, item.ref)))}
            onChange={(event) => void change(item.ref, !event.currentTarget.checked)}
          />
          <p className="mt-1 text-xs text-text-3">{item.description}</p>
          <p className="mt-1 min-w-0 truncate font-mono text-xs text-text-3" title={item.path}>
            {item.path}
          </p>
          {!item.canDisable && <p className="mt-1 text-xs text-text-3">{item.reason}</p>}
        </div>
      ))}
      {stale.map((ref) => (
        <div key={JSON.stringify(ref)} className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-xs text-red">
            {msg("关闭规则的来源已变化：{0}", ref.name)}
          </p>
          <Button size="xs" disabled={busy} onClick={() => void change(ref, false)}>
            {msg("移除失效规则")}
          </Button>
        </div>
      ))}
      {query.data?.items.length === 0 && (
        <p role="status" className="text-xs text-text-3">
          {msg("这个 CLI 没有发现可复制的 Skill。")}
        </p>
      )}
    </section>
  );
}
