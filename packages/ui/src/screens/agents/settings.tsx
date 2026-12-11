import {
  normalizeAgentConfiguration,
  normalizeAgentEnvRefs,
  providerForRuntime,
  type AgentPatch,
} from "@align/contracts";
import { ArchiveAgentModal } from "./archive-agent.js";
import { Autocomplete, Select, TextInput } from "@mantine/core";
import {
  IconChevronDown,
  IconChevronUp,
  IconPlus,
  IconRefresh,
  IconTrash,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { CliMark } from "../../components/brand.js";
import { Button, IconButton } from "../../components/primitives.js";
import { CopyCommand, loginHint, runtimeConnectionLabel } from "../../components/runtime-lines.js";
import {
  ROLE_WORD,
  RUNTIME_STATUS,
  type Agent,
  type AgentRole,
  type Runtime,
} from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import { RuntimeStatusChip } from "../settings/runtimes.js";
import { cliFamilies } from "./cli-picker.js";
import { AgentIdentityFields } from "./identity-fields.js";
import {
  effortsForModel,
  modelCatalogForRuntime,
  modelIdsForRuntime,
  serviceTiersForModel,
} from "./model-options.js";
import { agentOperationError } from "./operations.js";

const STATUS_PRIORITY: Record<Runtime["status"], number> = {
  ready: 0,
  unauthenticated: 1,
  outdated: 2,
  error: 3,
  unprobed: 4,
  missing: 5,
};

export function AgentSettings({ agent }: { agent: Agent }) {
  const s = useStore();
  const [patch, setPatch] = useState<AgentPatch>({});
  const [busy, setBusy] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [showAllClis, setShowAllClis] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const autoProbed = useRef(false);
  const [envRows, setEnvRows] = useState(() =>
    Object.entries(agent.envRefs ?? {}).map(([target, source]) => ({
      id: crypto.randomUUID(),
      target,
      source,
    })),
  );
  const [envDirty, setEnvDirty] = useState(false);
  const prevAgentIdRef = useRef(agent.id);
  const serializedEnvRefs = JSON.stringify(agent.envRefs ?? {});

  useEffect(() => {
    const agentChanged = prevAgentIdRef.current !== agent.id;
    prevAgentIdRef.current = agent.id;
    if (agentChanged) {
      setPatch({});
      setEnvDirty(false);
      setSavedNotice(false);
      setError(null);
      setEnvRows(
        Object.entries(agent.envRefs ?? {}).map(([target, source]) => ({
          id: crypto.randomUUID(),
          target,
          source,
        })),
      );
      return;
    }
    if (envDirty) return;
    setEnvRows(
      Object.entries(agent.envRefs ?? {}).map(([target, source]) => ({
        id: crypto.randomUUID(),
        target,
        source,
      })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id, serializedEnvRefs, envDirty]);

  const value = { ...agent, ...patch };
  const runtime = s.runtimes.find((item) => item.id === value.runtime);
  const modelCatalog = useMemo(() => modelCatalogForRuntime(runtime), [runtime]);
  const modelMap = useMemo(
    () => new Map(modelCatalog.map((item) => [item.id, item] as const)),
    [modelCatalog],
  );
  const modelIds = useMemo(() => modelIdsForRuntime(runtime), [runtime]);
  const modelEfforts = useMemo(() => effortsForModel(runtime, value.model), [runtime, value.model]);
  const modelServiceTiers = useMemo(
    () => serviceTiersForModel(runtime, value.model),
    [runtime, value.model],
  );
  const unavailableModels = runtime?.unavailableModels ?? [];
  const hint = runtime ? loginHint(runtime) : null;
  const isCoordinator = value.role === "coordinator";

  const needsInitialProbe =
    s.runtimes.length > 0 &&
    (s.runtimes.some((item) => item.status === "unprobed") ||
      (runtime?.status === "ready" &&
        !runtime.modelCatalog?.length &&
        runtime.models.length === 0));

  useEffect(() => {
    if (autoProbed.current || !needsInitialProbe) return;
    autoProbed.current = true;
    setProbing(true);
    void s.probeRuntimes(undefined, { silent: true }).finally(() => setProbing(false));
  }, [needsInitialProbe, s]);

  const families = useMemo(() => {
    const groups = cliFamilies(s.runtimes);
    return [...groups].sort((a, b) => {
      const aSelected = a.runtimes.some((r) => r.id === value.runtime) ? 0 : 1;
      const bSelected = b.runtimes.some((r) => r.id === value.runtime) ? 0 : 1;
      return (
        STATUS_PRIORITY[a.primary.status] - STATUS_PRIORITY[b.primary.status] ||
        aSelected - bSelected ||
        a.name.localeCompare(b.name)
      );
    });
  }, [s.runtimes, value.runtime]);

  const readyCount = useMemo(
    () => families.filter((family) => family.primary.status === "ready").length,
    [families],
  );

  const selectedFamily = useMemo(
    () => families.find((family) => family.runtimes.some((r) => r.id === value.runtime)),
    [families, value.runtime],
  );

  const visibleFamilies = useMemo(() => {
    if (showAllClis || families.length <= 6) return families;
    const head = families.slice(0, 6);
    if (selectedFamily && !head.some((item) => item.key === selectedFamily.key)) {
      return [...head.slice(0, 5), selectedFamily];
    }
    return head;
  }, [families, selectedFamily, showAllClis]);

  const change = (next: AgentPatch) => {
    setSavedNotice(false);
    setPatch((current) => ({ ...current, ...next }));
  };

  const selectRuntime = (runtimeId: string) => {
    change({
      runtime: runtimeId,
      provider: providerForRuntime(runtimeId),
      model: "",
      effort: "",
      serviceTier: "",
      ...(runtimeId !== value.runtime ? { disabledRuntimeSkills: [] } : {}),
    });
    const picked = s.runtimes.find((item) => item.id === runtimeId);
    if (
      picked &&
      (picked.status === "unprobed" ||
        (picked.status === "ready" && !picked.modelCatalog?.length && picked.models.length === 0))
    ) {
      void probeOne(runtimeId);
    }
  };

  const write = async (next: AgentPatch, accepted?: () => void) => {
    setBusy(true);
    setError(null);
    setSavedNotice(false);
    try {
      await s.updateAgent(agent.id, { ...next, ...normalizeAgentConfiguration(next) });
      accepted?.();
    } catch (cause) {
      setError(agentOperationError(cause));
    } finally {
      setBusy(false);
    }
  };

  const saveAll = async () => {
    try {
      let nextPatch: AgentPatch = { ...patch };
      if (nextPatch.name !== undefined) nextPatch = { ...nextPatch, name: nextPatch.name.trim() };
      if (nextPatch.model !== undefined)
        nextPatch = { ...nextPatch, model: nextPatch.model.trim() };
      if (envDirty) {
        const entries = envRows
          .map((row) => ({ target: row.target.trim(), source: row.source.trim() }))
          .filter((row) => row.target || row.source);
        if (new Set(entries.map((row) => row.target)).size !== entries.length) {
          throw new Error(msg("目标变量名称不能重复。"));
        }
        const envRefs = normalizeAgentEnvRefs(
          Object.fromEntries(entries.map((row) => [row.target, row.source])),
        );
        nextPatch = { ...nextPatch, envRefs };
      }
      await write(nextPatch, () => {
        if (nextPatch.role === "coordinator" && s.project?.coordinatorId !== agent.id) {
          s.updateProject({ coordinatorId: agent.id });
        } else if (
          nextPatch.role &&
          nextPatch.role !== "coordinator" &&
          s.project?.coordinatorId === agent.id
        ) {
          const replacement =
            s.agents.find((a) => !a.archived && a.id !== agent.id && a.role === "coordinator")
              ?.id ?? null;
          s.updateProject({ coordinatorId: replacement });
        }
        setPatch({});
        setEnvDirty(false);
        setSavedNotice(true);
      });
    } catch (cause) {
      setError(agentOperationError(cause));
    }
  };

  const probeAll = async () => {
    setProbing(true);
    setError(null);
    const result = await s.probeRuntimes(undefined, { silent: true });
    if (!result) setError(s.lastError ?? msg("连接暂不可用，请重新检查。"));
    setProbing(false);
  };

  const probeOne = async (runtimeId: string) => {
    setProbing(true);
    setError(null);
    const result = await s.probeRuntimes([runtimeId], { silent: true });
    if (!result) setError(s.lastError ?? msg("连接暂不可用，请重新检查。"));
    setProbing(false);
  };

  const hasChanges = Object.keys(patch).length > 0 || envDirty;

  return (
    <div className="min-w-0">
      {error && (
        <p
          role="alert"
          className="mb-5 rounded-xl border border-line-1 bg-tint-red px-4 py-2.5 break-words text-[12px] text-red"
        >
          {error}
        </p>
      )}

      <fieldset disabled={busy} className="m-0 min-w-0 space-y-6 border-0 p-0">
        {/* 1. CLI & Execution Config — Live Readiness First */}
        <section className="rounded-xl border border-line-1 bg-panel p-5">
          <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="min-w-0 truncate text-[15px] font-semibold text-text-1">
                  {msg("CLI 与执行配置")}
                </h2>
                <span className="shrink-0 whitespace-nowrap rounded-md bg-panel-2 px-2 py-0.5 text-[11px] text-text-2">
                  {msg("本机可用 {0} 个 CLI", readyCount)}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-text-3">
                {msg("优先展示本机已就绪的 CLI；未登录或未安装的工具会直接标出当前状态。")}
              </p>
            </div>

            <Button
              variant="ghost"
              size="xs"
              loading={probing}
              leftSection={<IconRefresh size={13} />}
              onClick={() => void probeAll()}
            >
              {msg("探测全部 CLI")}
            </Button>
          </div>

          {/* Visual CLI Readiness Picker */}
          <div
            role="radiogroup"
            aria-label={msg("选择运行时 CLI")}
            className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
          >
            {visibleFamilies.map((family) => {
              const selected = family.runtimes.some((r) => r.id === value.runtime);
              const status = family.primary.status;
              const isReady = status === "ready";
              return (
                <button
                  key={family.key}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => selectRuntime(family.primary.id)}
                  className={cn(
                    "flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors",
                    selected
                      ? "border-purple-border bg-tint-purple"
                      : isReady
                        ? "border-line-1 bg-panel-2 hover:border-line-2 hover:bg-hover"
                        : "border-line-1 bg-panel opacity-75 hover:border-line-2 hover:bg-hover hover:opacity-100",
                  )}
                >
                  <CliMark runtime={family.primary.id} size={22} />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center justify-between gap-1.5">
                      <span className="min-w-0 truncate text-[12.5px] font-medium text-text-1">
                        {family.name}
                      </span>
                      <RuntimeStatusChip status={status} />
                    </div>
                    <div className="mt-0.5 min-w-0 truncate font-mono text-[11px] text-text-3">
                      {family.primary.version
                        ? `v${family.primary.version}`
                        : msg(RUNTIME_STATUS[status].label)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {families.length > 6 && (
            <div className="mt-2.5">
              <Button
                variant="ghost"
                size="xs"
                leftSection={
                  showAllClis ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />
                }
                onClick={() => setShowAllClis((prev) => !prev)}
              >
                {showAllClis ? msg("收起其余 CLI") : msg("展开全部 {0} 个 CLI", families.length)}
              </Button>
            </div>
          )}

          {/* Live Diagnostic Banner for Currently Selected CLI */}
          {runtime && (
            <div
              className={cn(
                "mt-4 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-line-1 px-3 py-2 text-[12px]",
                runtime.status === "ready"
                  ? "bg-panel-2 text-text-2"
                  : runtime.status === "unauthenticated" || runtime.status === "outdated"
                    ? "bg-tint-amber text-text-1"
                    : runtime.status === "error" || runtime.status === "missing"
                      ? "bg-tint-red text-text-1"
                      : "bg-panel-2 text-text-3",
              )}
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <RuntimeStatusChip status={runtime.status} />
                <span className="min-w-0 truncate font-medium text-text-1">
                  {runtime.name}
                  {runtime.version ? ` v${runtime.version}` : ""}
                </span>
                {hint ? (
                  <CopyCommand text={hint} className="max-w-[260px]" />
                ) : runtime.message ? (
                  <span className="min-w-0 truncate text-text-2" title={runtime.message}>
                    · {runtime.message}
                  </span>
                ) : runtime.binary ? (
                  <span
                    className="min-w-0 truncate font-mono text-[11px] text-text-3"
                    title={runtime.binary}
                  >
                    · {runtime.binary}
                  </span>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {selectedFamily && selectedFamily.runtimes.length > 1 && (
                  <div className="w-[160px] shrink-0">
                    <Select
                      aria-label={msg("连接方式")}
                      size="xs"
                      value={value.runtime}
                      data={selectedFamily.runtimes.map((item) => ({
                        value: item.id,
                        label: runtimeConnectionLabel(item),
                      }))}
                      allowDeselect={false}
                      onChange={(nextId) => nextId && selectRuntime(nextId)}
                    />
                  </div>
                )}
                <Button
                  variant="ghost"
                  size="xs"
                  loading={probing}
                  leftSection={<IconRefresh size={12} />}
                  onClick={() => void probeOne(runtime.id)}
                >
                  {msg("重新探测")}
                </Button>
              </div>
            </div>
          )}

          {/* Model, Thinking, Execution Tier & Workspace */}
          <div className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2">
            <Autocomplete
              label={msg("模型")}
              placeholder={msg("留空用默认模型")}
              description={
                probing
                  ? msg("正在探测可用模型…")
                  : runtime?.status === "ready" && modelIds.length > 0
                    ? msg("共发现 {0} 个模型，留空用默认模型", modelIds.length)
                    : runtime && runtime.status !== "ready"
                      ? msg("当前 CLI 尚未就绪，就绪后自动发现可用模型")
                      : undefined
              }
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
              value={value.model}
              onChange={(model) => {
                const trimmed = model.trim();
                const nextEfforts = effortsForModel(runtime, model);
                const nextTiers = serviceTiersForModel(runtime, model);
                const knownModel = !trimmed || modelMap.has(trimmed);
                change({
                  model,
                  ...(value.effort && !nextEfforts.includes(value.effort) ? { effort: "" } : {}),
                  ...(knownModel &&
                  value.serviceTier &&
                  !nextTiers.some((tier) => tier.id === value.serviceTier)
                    ? { serviceTier: "" }
                    : {}),
                });
              }}
            />
            {modelEfforts.length > 0 || value.effort ? (
              <Select
                label={msg("推理强度")}
                placeholder={msg("默认")}
                data={[...new Set([...modelEfforts, ...(value.effort ? [value.effort] : [])])]}
                value={value.effort || null}
                clearable
                onChange={(effort) => change({ effort: effort ?? "" })}
              />
            ) : null}
            {modelServiceTiers.length > 0 || value.serviceTier ? (
              <Select
                label={msg("执行档位")}
                placeholder={msg("默认")}
                data={[
                  ...modelServiceTiers.map((tier) => ({
                    value: tier.id,
                    label: tier.description ? `${tier.name} · ${tier.description}` : tier.name,
                  })),
                  ...(value.serviceTier &&
                  !modelServiceTiers.some((tier) => tier.id === value.serviceTier)
                    ? [{ value: value.serviceTier, label: value.serviceTier }]
                    : []),
                ]}
                value={value.serviceTier || null}
                clearable
                onChange={(serviceTier) => change({ serviceTier: serviceTier ?? "" })}
              />
            ) : null}
            {!isCoordinator && (
              <Select
                label={msg("工作区")}
                value={value.isolation}
                data={[
                  { value: "worktree", label: msg("独立工作区") },
                  { value: "shared", label: msg("共享工作区") },
                ]}
                allowDeselect={false}
                onChange={(isolation) =>
                  isolation && change({ isolation: isolation as Agent["isolation"] })
                }
              />
            )}
          </div>
          {unavailableModels.length > 0 && (
            <details className="mt-3 rounded-lg border border-line-1 bg-panel-2 px-3 py-2 text-[12px]">
              <summary className="min-w-0 cursor-pointer truncate text-text-2">
                {msg("需升级 CLI 才可用的模型（{0}）", unavailableModels.length)}
              </summary>
              <ul className="mt-2 space-y-1 text-[11.5px] text-text-3">
                {unavailableModels.map((item) => (
                  <li key={item.id} className="min-w-0 truncate">
                    <span className="font-mono text-text-2">{item.label}</span>
                    {item.reason ? ` — ${item.reason}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {isCoordinator && (
            <p className="mt-3 text-[12px] text-text-3">
              {msg("总负责直接在当前仓库里对话与协调，不创建独立工作区。")}
            </p>
          )}
        </section>

        {/* 2. Identity */}
        <section className="rounded-xl border border-line-1 bg-panel p-5">
          <h2 className="mb-4 min-w-0 truncate text-[15px] font-semibold text-text-1">
            {msg("基本信息")}
          </h2>
          <AgentIdentityFields
            value={{
              name: value.name,
              description: value.description ?? "",
              avatar: value.avatar ?? null,
            }}
            change={change}
          />
        </section>

        {/* 3. Advanced Align-Specific Options (Collapsed by default unless envRefs populated) */}
        <details open={envRows.length > 0} className="rounded-xl border border-line-1 bg-panel p-5">
          <summary className="flex min-w-0 cursor-pointer items-center justify-between gap-2 text-[14px] font-medium text-text-1">
            <span className="min-w-0 truncate">
              {msg("高级选项")}
              {envRows.length > 0 ? ` (${envRows.length})` : ""}
            </span>
            <span className="shrink-0 whitespace-nowrap text-[12px] font-normal text-text-3">
              {msg("角色、并发与凭据变量")}
            </span>
          </summary>

          <div className="mt-4 space-y-5 border-t border-line-1 pt-4">
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Select
                label={msg("执行角色")}
                value={value.role}
                data={(["worker", "coordinator", "reviewer"] as AgentRole[]).map((role) => ({
                  value: role,
                  label: msg(ROLE_WORD[role]),
                }))}
                allowDeselect={false}
                onChange={(role) => role && change({ role: role as AgentRole })}
              />
              {!isCoordinator && (
                <Select
                  label={msg("最大并发任务数")}
                  value={String(value.maxConcurrent ?? 1)}
                  data={[
                    { value: "1", label: msg("1 个（超出自动排队）") },
                    { value: "2", label: msg("2 个并行") },
                    { value: "3", label: msg("3 个并行") },
                    { value: "4", label: msg("4 个并行") },
                    ...((value.maxConcurrent ?? 1) > 4
                      ? [
                          {
                            value: String(value.maxConcurrent),
                            label: msg("{0} 个并行", value.maxConcurrent!),
                          },
                        ]
                      : []),
                  ]}
                  allowDeselect={false}
                  onChange={(next) => next && change({ maxConcurrent: Number(next) })}
                />
              )}
            </div>

            <div className="space-y-3 border-t border-line-1 pt-4">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <span className="min-w-0 truncate text-[13px] font-medium text-text-1">
                  {msg("凭据环境变量")}
                </span>
                <span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">
                  {msg("仅存变量名，不存密钥值")}
                </span>
              </div>
              <p className="text-[12px] leading-relaxed text-text-3">
                {msg(
                  "目标名称支持 API_KEY、TOKEN、SECRET、PASSWORD 类凭据及 AWS 密钥；启动路径与权限配置保持由运行时管理。",
                )}
              </p>
              {envRows.map((row) => (
                <div key={row.id} className="flex min-w-0 items-end gap-2">
                  <TextInput
                    label={msg("目标变量")}
                    aria-label={msg("目标变量")}
                    value={row.target}
                    onChange={(event) => {
                      const target = event.currentTarget.value;
                      setEnvDirty(true);
                      setSavedNotice(false);
                      setEnvRows((current) =>
                        current.map((item) => (item.id === row.id ? { ...item, target } : item)),
                      );
                    }}
                    className="min-w-0 flex-1"
                    placeholder="SERVICE_API_KEY"
                  />
                  <TextInput
                    label={msg("本机变量")}
                    aria-label={msg("本机变量")}
                    value={row.source}
                    onChange={(event) => {
                      const source = event.currentTarget.value;
                      setEnvDirty(true);
                      setSavedNotice(false);
                      setEnvRows((current) =>
                        current.map((item) => (item.id === row.id ? { ...item, source } : item)),
                      );
                    }}
                    className="min-w-0 flex-1"
                    placeholder="MY_SERVICE_API_KEY"
                  />
                  <IconButton
                    label={msg("移除变量引用")}
                    onClick={() => {
                      setEnvDirty(true);
                      setSavedNotice(false);
                      setEnvRows((current) => current.filter((item) => item.id !== row.id));
                    }}
                  >
                    <IconTrash size={15} />
                  </IconButton>
                </div>
              ))}
              <Button
                variant="ghost"
                size="xs"
                leftSection={<IconPlus size={14} />}
                disabled={envRows.length >= 32}
                onClick={() => {
                  setEnvDirty(true);
                  setSavedNotice(false);
                  setEnvRows((current) => [
                    ...current,
                    { id: crypto.randomUUID(), target: "", source: "" },
                  ]);
                }}
              >
                {msg("添加变量引用")}
              </Button>
            </div>
          </div>
        </details>
      </fieldset>

      <ArchiveAgentModal
        agent={archiving ? agent : null}
        onClose={() => setArchiving(false)}
        onArchived={() => s.go("agents")}
      />

      {/* Bottom Action Bar */}
      <div className="mt-6 flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-line-1 pt-5">
        <div>
          {!agent.archived && (
            <Button
              variant="ghost"
              leftSection={<IconTrash size={14} />}
              disabled={busy}
              onClick={() => setArchiving(true)}
            >
              {msg("归档这个智能体")}
            </Button>
          )}
        </div>

        <div className="flex items-center gap-3">
          {savedNotice && !hasChanges && (
            <span className="shrink-0 whitespace-nowrap text-[12px] text-green">
              {msg("已保存")}
            </span>
          )}
          <Button
            variant="primary"
            loading={busy}
            disabled={busy || !hasChanges || !value.name.trim()}
            onClick={() => void saveAll()}
          >
            {msg("保存")}
          </Button>
        </div>
      </div>
    </div>
  );
}
