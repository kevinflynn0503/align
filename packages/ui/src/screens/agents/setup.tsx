import { runtimeIdOf } from "@align/contracts";
import { Autocomplete } from "@mantine/core";
import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconChevronRight,
  IconRefresh,
} from "@tabler/icons-react";
import { useRef, useState } from "react";

import { CliMark } from "../../components/brand.js";
import { Button } from "../../components/primitives.js";
import {
  CopyCommand,
  loginHint,
  RuntimeStatusWord,
  runtimeConnectionLabel,
} from "../../components/runtime-lines.js";
import type { Agent, Runtime } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import { nextName } from "../onboarding/pick-agent.js";

import { CliPicker, cliFamilies } from "./cli-picker.js";
import { AgentIdentityFields } from "./identity-fields.js";
import {
  effortsForModel,
  modelCatalogForRuntime,
  modelIdsForRuntime,
  serviceTiersForModel,
} from "./model-options.js";
import { type AgentDraft, SetupOptions } from "./setup-options.js";

function defaultRuntimeForProject(defaultProvider: string | undefined): string {
  if (
    defaultProvider === "codex" ||
    defaultProvider === "claude-code" ||
    defaultProvider === "opencode"
  ) {
    return runtimeIdOf({ provider: defaultProvider });
  }
  const trimmed = defaultProvider?.trim();
  return runtimeIdOf({ provider: "codex", ...(trimmed ? { runtime: trimmed } : {}) });
}

function availability(runtime: Runtime | undefined): string {
  if (!runtime) return msg("这个 CLI 配置不在当前目录中，请选择其他 CLI。");
  if (runtime.status === "ready") return msg("已安装并登录，可以开始会话。");
  if (runtime.status === "unprobed") return msg("检查本机连接后，即可使用这个 CLI。");
  if (runtime.status === "missing") return msg("先在本机安装这个 CLI，再重新检查连接。");
  if (runtime.status === "unauthenticated") return msg("在终端完成登录后，回到这里重新检查。");
  return runtime.message ?? msg("连接暂不可用，请重新检查。");
}

/** One guided setup, embedded in the conversation or hosted in the Agent editor. */
export function AgentSetup({
  agent = null,
  duplicateSource,
  coordinator = false,
  onSaved,
  onCancel,
  onSavingChange,
}: {
  agent?: Agent | null;
  duplicateSource?: Agent;
  coordinator?: boolean;
  onSaved: (id: string) => void;
  onCancel?: () => void;
  onSavingChange?: (saving: boolean) => void;
}) {
  const s = useStore();
  // A retry after the Agent write but before project binding must update the same Agent.
  const openedRoot = useRef(s.project?.repoRoot);
  const id = useRef(agent?.id ?? `agent-${crypto.randomUUID()}`);
  const source = agent ?? duplicateSource;
  const [draft, setDraft] = useState<AgentDraft>(() => ({
    name: duplicateSource
      ? msg("{0} 的副本", duplicateSource.name)
      : (agent?.name ?? nextName(s.agents.map((a) => a.name))),
    description: source?.description ?? "",
    avatar: source?.avatar ?? null,
    runtime: source?.runtime ?? defaultRuntimeForProject(s.project?.defaultProvider),
    model: source?.model ?? "",
    instructions: source?.instructions ?? "",
    isolation: source?.isolation ?? (coordinator ? "shared" : "worktree"),
    effort: source?.effort ?? "",
    serviceTier: source?.serviceTier ?? "",
    role: coordinator ? "coordinator" : (source?.role ?? "worker"),
    ...(source?.mcp ? { mcp: structuredClone(source.mcp) } : {}),
    disabledRuntimeSkills: [...(source?.disabledRuntimeSkills ?? [])],
    skills: [...(source?.skills ?? [])],
    ...(source?.maxConcurrent !== undefined ? { maxConcurrent: source.maxConcurrent } : {}),
    ...(source?.envRefs ? { envRefs: { ...source.envRefs } } : {}),
  }));
  const [choosing, setChoosing] = useState(!source);
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const busy = saving || probing;
  const runtime = s.runtimes.find((r) => r.id === draft.runtime);
  const modelCatalog = modelCatalogForRuntime(runtime);
  const modelMap = new Map(modelCatalog.map((item) => [item.id, item] as const));
  const modelIds = modelIdsForRuntime(runtime);
  const families = cliFamilies(s.runtimes);
  const family = families.find((f) => f.runtimes.some((r) => r.id === draft.runtime));
  const hint = runtime && loginHint(runtime);
  const change = (patch: Partial<AgentDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const pickRuntime = (runtimeId: string) => {
    if (runtimeId !== draft.runtime) {
      const next = s.runtimes.find((r) => r.id === runtimeId);
      const nextEfforts = effortsForModel(next, "");
      const nextTiers = serviceTiersForModel(next, "");
      change({
        runtime: runtimeId,
        model: "",
        effort: nextEfforts.includes(draft.effort) ? draft.effort : "",
        serviceTier: nextTiers.some((tier) => tier.id === draft.serviceTier)
          ? draft.serviceTier
          : "",
        disabledRuntimeSkills: [],
      });
    }
    setConnectionFailed(false);
    setFailed(false);
  };
  const probe = async () => {
    setProbing(true);
    setFailed(false);
    const result = await s.probeRuntimes([draft.runtime], { silent: true });
    setProbing(false);
    if (!result) setFailed(true);
    const ready = result?.find((r) => r.id === draft.runtime)?.status === "ready";
    setConnectionFailed(!ready);
    return ready;
  };
  const save = async () => {
    if (!draft.name.trim() || busy) return;
    if (openedRoot.current !== s.project?.repoRoot) {
      setFailed(true);
      return;
    }
    setSaving(true);
    setFailed(false);
    onSavingChange?.(true);
    try {
      if (coordinator && !(await probe())) return;
      const saved = await s.saveAgent(
        {
          ...draft,
          id: id.current,
          name: draft.name.trim(),
          model: draft.model.trim(),
          instructions: draft.instructions.trim(),
        },
        { coordinator, ...(openedRoot.current ? { expectedRepoRoot: openedRoot.current } : {}) },
      );
      if (saved) onSaved(saved);
      else setFailed(true);
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  if (openedRoot.current !== s.project?.repoRoot)
    return (
      <div role="alert">
        <p>{msg("项目已切换，请重新打开智能体设置。")}</p>
        {onCancel && <Button onClick={onCancel}>{msg("取消")}</Button>}
      </div>
    );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <nav aria-label={msg("连接步骤")} className="flex min-w-0 items-center gap-2 text-[11.5px]">
        <span
          className={cn("min-w-0 truncate", choosing ? "font-medium text-text-1" : "text-text-3")}
        >
          {msg("1 · 选择 CLI")}
        </span>
        <IconChevronRight size={12} className="shrink-0 text-text-4" />
        <span
          className={cn("min-w-0 truncate", !choosing ? "font-medium text-text-1" : "text-text-3")}
        >
          {msg("2 · 设置智能体")}
        </span>
      </nav>
      <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
        {choosing ? (
          <CliPicker
            families={families}
            selected={draft.runtime}
            onPick={(picked) => {
              // Returning to a family keeps an already selected one-shot mode.
              if (picked.key !== runtime?.key) pickRuntime(picked.id);
              setChoosing(false);
            }}
          />
        ) : (
          <div className="flex min-w-0 flex-col gap-5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-block">
                <CliMark runtime={draft.runtime} size={30} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="min-w-0 truncate text-[16px] font-semibold">
                  {family?.name ?? agent?.providerName ?? msg("选择 CLI")}
                </h3>
                <p className="mt-0.5 min-w-0 truncate text-[12px] text-text-3">
                  {coordinator
                    ? msg("你的前台智能体")
                    : runtime
                      ? runtimeConnectionLabel(runtime)
                      : msg("选择 CLI")}
                </p>
              </div>
              <Button
                variant="ghost"
                size="xs"
                leftSection={<IconArrowLeft size={13} />}
                onClick={() => setChoosing(true)}
              >
                {msg("更换 CLI")}
              </Button>
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-3">
              <div className="sm:col-span-full">
                <AgentIdentityFields
                  value={{ name: draft.name, description: draft.description, avatar: draft.avatar }}
                  change={change}
                />
              </div>
              <Autocomplete
                label={msg("模型")}
                placeholder={msg("留空用默认模型")}
                data={modelIds}
                maxDropdownHeight={280}
                renderOption={({ option }) => {
                  const meta = modelMap.get(option.value);
                  const title = meta?.label && meta.label !== meta.id ? meta.label : option.value;
                  const sub = meta?.label && meta.label !== meta.id ? meta.id : meta?.provider;
                  return (
                    <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="min-w-0 truncate text-[12.5px] text-text-1">{title}</div>
                        {sub && (
                          <div className="min-w-0 truncate font-mono text-[11px] text-text-3">
                            {sub}
                          </div>
                        )}
                      </div>
                      {meta?.default && (
                        <span className="shrink-0 whitespace-nowrap rounded bg-panel-2 px-1.5 py-0.5 text-[10.5px] text-text-3">
                          {msg("默认")}
                        </span>
                      )}
                    </div>
                  );
                }}
                value={draft.model}
                onChange={(model) => {
                  const nextEfforts = effortsForModel(runtime, model);
                  const nextTiers = serviceTiersForModel(runtime, model);
                  change({
                    model,
                    ...(draft.effort && !nextEfforts.includes(draft.effort) ? { effort: "" } : {}),
                    ...(draft.serviceTier &&
                    !nextTiers.some((tier) => tier.id === draft.serviceTier)
                      ? { serviceTier: "" }
                      : {}),
                  });
                }}
                comboboxProps={{ withinPortal: true }}
              />
            </div>
            <div
              className="flex flex-col gap-2 rounded-xl bg-block px-3.5 py-3"
              role="status"
              aria-live="polite"
            >
              <div className="flex min-w-0 items-center gap-2">
                <RuntimeStatusWord status={runtime?.status ?? "unprobed"} />
                {runtime?.version && (
                  <span className="min-w-0 truncate font-mono text-[11px] text-text-3">
                    {runtime.version}
                  </span>
                )}
                <span className="flex-1" />
                <Button
                  variant="link"
                  size="xs"
                  leftSection={<IconRefresh size={13} />}
                  loading={probing}
                  onClick={() => void probe()}
                >
                  {msg("重新探测")}
                </Button>
              </div>
              <p className="text-[12px] leading-relaxed text-text-2">{availability(runtime)}</p>
              {hint && <CopyCommand text={hint} />}
              {runtime?.status === "missing" && runtime.message && (
                <details className="text-[11.5px] text-text-3">
                  <summary className="min-w-0 cursor-pointer truncate">
                    {msg("查看连接详情")}
                  </summary>
                  <p className="mt-1.5 break-words leading-relaxed">{runtime.message}</p>
                </details>
              )}
              {connectionFailed && coordinator && (
                <p className="text-[12px] leading-relaxed text-text-3">
                  {msg("连接恢复后即可继续，你的设置已保留。")}
                </p>
              )}
            </div>
            <SetupOptions
              draft={draft}
              runtime={runtime}
              variants={family?.runtimes ?? []}
              coordinator={coordinator}
              change={change}
              pickRuntime={pickRuntime}
            />
          </div>
        )}
      </fieldset>
      {failed && (
        <p
          role="alert"
          className="rounded-lg bg-tint-red px-3 py-2 text-[12px] leading-relaxed text-red"
        >
          {s.lastError ?? msg("保存失败，请重试。")}
        </p>
      )}
      {(onCancel || !choosing) && (
        <div className="flex min-w-0 items-center justify-end gap-2 border-t border-line-1 pt-4">
          {!choosing && !coordinator && runtime?.status !== "ready" && (
            <span className="min-w-0 flex-1 truncate text-[11.5px] text-text-3">
              {msg("可先保存配置，连接后再开始工作。")}
            </span>
          )}
          {onCancel && (
            <Button variant="ghost" disabled={busy} onClick={onCancel}>
              {msg("取消")}
            </Button>
          )}
          {!choosing && (
            <Button
              variant="primary"
              disabled={busy || !draft.name.trim()}
              loading={saving}
              rightSection={coordinator ? <IconArrowRight size={14} /> : <IconCheck size={14} />}
              onClick={() => void save()}
            >
              {coordinator ? msg("连接并开始") : agent ? msg("保存") : msg("创建")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
