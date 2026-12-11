import {
  normalizeAgentConfiguration,
  type AgentPatch,
  type RuntimeModelOption,
  type RuntimeModelServiceTier,
} from "@align/contracts";
import { Menu } from "@mantine/core";
import { IconBolt, IconCheck, IconChevronDown, IconRefresh } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { CliMark } from "./brand.js";
import type { Agent } from "../data/model.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";
import {
  effortsForModel,
  modelCatalogForRuntime,
  serviceTiersForModel,
} from "../screens/agents/model-options.js";
import { RuntimeStatusChip } from "../screens/settings/runtimes.js";
import { useStore } from "../store.js";

/*
 * Inline runtime control for chat composers (Coordinator & Channel chat):
 * `ComposerModelMenu` picks model, reasoning effort and speed tier together and
 * shows the value the next turn will actually use. An empty Agent field
 * resolves to the runtime's own default, never to a "default" word.
 */

const PILL =
  "inline-flex h-7 min-w-0 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11.5px] text-text-2 transition-colors hover:bg-hover hover:text-text-1 disabled:cursor-default disabled:opacity-45";

const CHECK = <IconCheck size={13} className="text-purple" />;

/** Reasoning effort as people say it; unknown levels keep the CLI's own word. */
function effortWord(effort: string): string {
  const words: Record<string, string> = {
    minimal: msg("最低"),
    low: msg("低"),
    medium: msg("中"),
    high: msg("高"),
    xhigh: msg("很高"),
    max: msg("最高"),
  };
  return words[effort] ?? effort;
}

/** Speed tier as people say it; unknown tiers keep the CLI's own name. */
function tierWord(tier: RuntimeModelServiceTier): string {
  const words: Record<string, string> = {
    standard: msg("标准"),
    fast: msg("快速"),
    flex: msg("弹性"),
  };
  return words[tier.id] ?? tier.name;
}

/** Agent, runtime and a writer for the composer control. */
function useComposerAgent(agent: Agent | undefined) {
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const runtime = useMemo(
    () => (agent ? s.runtimes.find((item) => item.id === agent.runtime) : undefined),
    [agent, s.runtimes],
  );
  const update = (patch: AgentPatch) => {
    if (!agent) return;
    setBusy(true);
    void s
      .updateAgent(agent.id, { ...patch, ...normalizeAgentConfiguration(patch) })
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };
  return { s, busy, runtime, update };
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Menu.Divider />
      <Menu.Label>{label}</Menu.Label>
      {children}
    </>
  );
}

/**
 * Model, reasoning effort and speed tier in one picker (as the Codex desktop
 * composer does): the right-hand control next to send.
 */
export function ComposerModelMenu({ agent }: { agent: Agent | undefined }) {
  const { s, busy, runtime, update } = useComposerAgent(agent);
  const [probing, setProbing] = useState(false);
  const autoProbed = useRef<string | null>(null);

  const needsProbe = Boolean(
    agent &&
    runtime &&
    (runtime.status === "unprobed" ||
      (runtime.status === "ready" && !runtime.modelCatalog?.length && runtime.models.length === 0)),
  );
  useEffect(() => {
    if (!agent || !needsProbe) return;
    if (autoProbed.current === agent.runtime) return;
    autoProbed.current = agent.runtime;
    setProbing(true);
    void s.probeRuntimes([agent.runtime], { silent: true }).finally(() => setProbing(false));
  }, [agent, needsProbe, s]);

  if (!agent) return null;

  const catalog = modelCatalogForRuntime(runtime);
  const unavailable = runtime?.unavailableModels ?? [];
  // The model the next turn uses: the Agent's, else the runtime's default, else its first.
  const model: RuntimeModelOption | undefined =
    catalog.find((item) => item.id === agent.model) ??
    (agent.model ? { id: agent.model } : undefined) ??
    catalog.find((item) => item.default) ??
    catalog[0];
  const modelLabel = model ? model.label || model.id : (runtime?.name ?? agent.providerName);

  const efforts = effortsForModel(runtime, agent.model);
  const effortOptions = [...new Set([...efforts, ...(agent.effort ? [agent.effort] : [])])];
  const effort =
    agent.effort ||
    model?.defaultEffort ||
    (effortOptions.includes("medium") ? "medium" : effortOptions[0]) ||
    "";

  const tiers = serviceTiersForModel(runtime, agent.model);
  const standardTier = tiers.find((tier) => tier.id === "standard") ?? tiers[0];
  const tier = tiers.find((item) => item.id === agent.serviceTier) ?? standardTier;
  const tierLabel = tier ? tierWord(tier) : agent.serviceTier ? agent.serviceTier : undefined;
  const showTier = Boolean((tier && tier.id !== standardTier?.id) || (!tier && agent.serviceTier));

  const selectModel = (next: string) => {
    const nextEfforts = effortsForModel(runtime, next);
    const nextTiers = serviceTiersForModel(runtime, next);
    update({
      model: next,
      effort: nextEfforts.includes(agent.effort) ? agent.effort : "",
      serviceTier: nextTiers.some((item) => item.id === agent.serviceTier)
        ? (agent.serviceTier ?? "")
        : "",
    });
  };
  const refreshModels = () => {
    setProbing(true);
    void s.probeRuntimes([agent.runtime], { silent: true }).finally(() => setProbing(false));
  };

  const summary = [modelLabel, effort ? effortWord(effort) : "", showTier ? tierLabel : ""]
    .filter(Boolean)
    .join(" · ");

  return (
    <Menu position="top-end" width={272} offset={6} withinPortal>
      <Menu.Target>
        <button
          type="button"
          disabled={busy}
          aria-label={msg("切换模型")}
          title={`${runtime?.name ?? agent.providerName} · ${summary}`}
          className={cn(PILL, "max-w-[240px]")}
        >
          <CliMark runtime={agent.runtime} size={13} />
          <span className="min-w-0 truncate text-text-1">{modelLabel}</span>
          {effort && <span className="shrink-0 whitespace-nowrap">{effortWord(effort)}</span>}
          {showTier && (
            <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap">
              <IconBolt size={11} className="text-text-3" />
              {tierLabel}
            </span>
          )}
          <IconChevronDown size={11} className="shrink-0 text-text-3" />
        </button>
      </Menu.Target>
      <Menu.Dropdown className="max-h-96 overflow-y-auto overflow-x-hidden">
        <Menu.Label>
          <span className="flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0 truncate">{runtime?.name ?? agent.providerName}</span>
            {runtime && <RuntimeStatusChip status={runtime.status} />}
          </span>
        </Menu.Label>
        {catalog.map((item) => (
          <Menu.Item
            key={item.id}
            rightSection={model?.id === item.id ? CHECK : null}
            onClick={() => selectModel(item.id)}
          >
            <span className="block min-w-0 truncate text-[12.5px]">{item.label || item.id}</span>
          </Menu.Item>
        ))}
        {agent.model && !catalog.some((item) => item.id === agent.model) && (
          <Menu.Item rightSection={CHECK} onClick={() => selectModel(agent.model)}>
            <span className="block min-w-0 truncate font-mono text-[12px]">{agent.model}</span>
          </Menu.Item>
        )}
        {catalog.length === 0 && !agent.model && (
          <Menu.Item disabled>
            <span className="block min-w-0 truncate text-[11.5px] text-text-3">
              {probing ? msg("正在探测模型列表…") : msg("当前 CLI 使用默认模型")}
            </span>
          </Menu.Item>
        )}
        {unavailable.length > 0 && (
          <Section label={msg("需升级 CLI 才可用的模型（{0}）", unavailable.length)}>
            {unavailable.map((item) => (
              <Menu.Item
                key={`unavailable:${item.id}`}
                disabled
                title={item.reason ? `${item.label} — ${item.reason}` : item.label}
              >
                <div className="min-w-0">
                  <div className="min-w-0 truncate text-[12px] text-text-3">{item.label}</div>
                  {item.reason && (
                    <div className="min-w-0 truncate text-[10.5px] text-text-4">{item.reason}</div>
                  )}
                </div>
              </Menu.Item>
            ))}
          </Section>
        )}
        {effortOptions.length > 0 && (
          <Section label={msg("推理强度")}>
            {effortOptions.map((level) => (
              <Menu.Item
                key={`effort:${level}`}
                rightSection={effort === level ? CHECK : null}
                onClick={() => update({ effort: level })}
              >
                <span className="block min-w-0 truncate text-[12.5px]">{effortWord(level)}</span>
              </Menu.Item>
            ))}
          </Section>
        )}
        {tiers.length > 0 && (
          <Section label={msg("速度")}>
            {tiers.map((item) => (
              <Menu.Item
                key={`tier:${item.id}`}
                rightSection={tier?.id === item.id ? CHECK : null}
                onClick={() => update({ serviceTier: item.id })}
              >
                <div className="min-w-0">
                  <div className="min-w-0 truncate text-[12.5px]">{tierWord(item)}</div>
                  {item.description && (
                    <div className="mt-0.5 min-w-0 truncate text-[11px] text-text-3">
                      {item.description}
                    </div>
                  )}
                </div>
              </Menu.Item>
            ))}
          </Section>
        )}
        <Menu.Divider />
        <Menu.Item
          leftSection={<IconRefresh size={13} />}
          disabled={probing}
          onClick={refreshModels}
        >
          <span className="block min-w-0 truncate text-[12px]">{msg("刷新模型列表")}</span>
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
