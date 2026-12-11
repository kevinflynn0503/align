import { Combobox, Popover, Select, TextInput, useCombobox } from "@mantine/core";
import { IconCheck, IconChevronDown, IconUserCog } from "@tabler/icons-react";
import { useEffect, useState } from "react";

import { AgentAvatar } from "../components/agent-avatar.js";
import { CliMark } from "../components/brand.js";
import { Button, Segment, SectionLabel } from "../components/primitives.js";
import type { Agent } from "../data/model.js";
import { msg } from "../lib/i18n.js";
import {
  effortsForModel,
  modelIdsForRuntime,
  serviceTiersForModel,
} from "../screens/agents/model-options.js";
import { useStore } from "../store.js";

import { Chip } from "./chip.js";
import {
  EFFORT_AWARE,
  EFFORTS,
  type Effort,
  hasOverride,
  type TurnOverride,
} from "./turn-override.js";

/*
 * The one chip the composer carries (32 §12.4). The Agent already owns its
 * model and effort, so neither is on the surface: the chip says who runs the
 * turn, and everything that can differ about this turn lives in its popover.
 */

/** SegmentedControl needs a non-empty value, so "the Agent's default" travels as `default`. */
const asValue = (e: Effort) => (e === "" ? "default" : e);

/**
 * Free text with the runtime's models as suggestions: a text box the whole
 * way (the suggestions are a convenience, not a constraint), so typing a model
 * the probe did not list keeps working.
 */
function ModelInput({
  value,
  options,
  placeholder,
  onChange,
  onEnter,
}: {
  value: string;
  options: string[];
  placeholder: string;
  onChange: (v: string) => void;
  onEnter: () => void;
}) {
  const combobox = useCombobox();
  const shown = options.filter((m) => m.toLowerCase().includes(value.trim().toLowerCase()));
  return (
    <Combobox
      store={combobox}
      withinPortal
      onOptionSubmit={(v) => {
        onChange(v);
        combobox.closeDropdown();
      }}
    >
      <Combobox.Target>
        <TextInput
          size="xs"
          value={value}
          aria-label={msg("这一轮用的模型")}
          placeholder={placeholder}
          onChange={(e) => {
            onChange(e.currentTarget.value);
            combobox.openDropdown();
          }}
          onClick={() => combobox.openDropdown()}
          onFocus={() => combobox.openDropdown()}
          onBlur={() => combobox.closeDropdown()}
          onKeyDown={(e) => {
            if (e.key === "Enter") onEnter();
          }}
          styles={{ input: { fontFamily: "var(--font-mono)", fontSize: 12 } }}
        />
      </Combobox.Target>
      <Combobox.Dropdown
        hidden={shown.length === 0}
        className="max-h-60 overflow-y-auto border border-line-2 bg-panel"
      >
        <Combobox.Options>
          {shown.map((m) => (
            <Combobox.Option key={m} value={m} className="font-mono text-[12px]">
              {m}
            </Combobox.Option>
          ))}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}

export function AgentChip({
  agent,
  agents,
  onAgent,
  override,
  onOverride,
}: {
  agent: Agent | undefined;
  agents: Agent[];
  onAgent: (id: string) => void;
  override: TurnOverride;
  onOverride: (next: TurnOverride) => void;
}) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [modelDraft, setModelDraft] = useState<string | null>(null);
  useEffect(() => {
    setModelDraft(null);
  }, [agent?.id]);
  const model = override.model ?? agent?.model ?? "";
  const effort: Effort = override.effort ?? agent?.effort ?? "";
  const draft = modelDraft ?? model;
  /** What this Agent's runtime reported (32 §5.3); absent until it was probed. */
  const runtime = agent ? s.runtimes.find((r) => r.id === agent.runtime) : undefined;
  const models = modelIdsForRuntime(runtime);
  const modelEfforts = effortsForModel(runtime, model);
  const efforts: { value: Effort; label: string }[] = modelEfforts.length
    ? [{ value: "", label: "默认" }, ...modelEfforts.map((e) => ({ value: e, label: e }))]
    : EFFORTS;
  /** Name of the CLI that has no effort flag, so the control changes nothing there. */
  const inert =
    agent && (runtime ? modelEfforts.length === 0 : !EFFORT_AWARE.has(agent.provider))
      ? (runtime?.name ?? agent.providerName)
      : null;

  const useForTurn = () => {
    onOverride({ ...override, model: draft.trim() || undefined });
    setModelDraft(null);
  };
  const saveModel = () => {
    const trimmed = draft.trim();
    if (agent && trimmed && trimmed !== agent.model) {
      const nextEfforts = effortsForModel(runtime, trimmed);
      const nextTiers = serviceTiersForModel(runtime, trimmed);
      void s
        .updateAgent(agent.id, {
          model: trimmed,
          effort: nextEfforts.includes(agent.effort) ? agent.effort : "",
          serviceTier: nextTiers.some((tier) => tier.id === agent.serviceTier)
            ? (agent.serviceTier ?? "")
            : "",
        })
        .catch(() => undefined);
    }
    onOverride({ ...override, model: undefined });
    setModelDraft(null);
  };
  const pickEffort = (v: string) => {
    const next = efforts.find((e) => asValue(e.value) === v)?.value ?? "";
    // Matching the Agent's stored effort clears the override; picking "" when
    // the Agent has a non-empty effort stores "" so the user can reset to default.
    onOverride({
      ...override,
      effort: next === (agent?.effort ?? "") ? undefined : next,
    });
  };
  const saveEffort = () => {
    if (agent) {
      void s.updateAgent(agent.id, { effort }).catch(() => undefined);
    }
    onOverride({ ...override, effort: undefined });
  };

  return (
    <Popover
      opened={open}
      onChange={setOpen}
      onClose={() => setModelDraft(null)}
      position="top-end"
      width={300}
      radius="md"
      withinPortal
    >
      <Popover.Target>
        <Chip
          onClick={() => setOpen((v) => !v)}
          title={msg("换一个 Agent")}
          className="max-w-[200px] gap-1.5"
        >
          {agent ? (
            <AgentAvatar agent={agent} size={16} badge={false} />
          ) : (
            <IconUserCog size={14} />
          )}
          <span className="min-w-0 truncate">{agent?.name ?? msg("选择 Agent")}</span>
          {agent && <CliMark runtime={agent.runtime} size={12} />}
          {hasOverride(override) && (
            <span
              role="img"
              aria-label={msg("这一轮有改动")}
              className="size-1.5 shrink-0 rounded-full bg-purple"
            />
          )}
          <IconChevronDown size={12} className="shrink-0 text-text-4" />
        </Chip>
      </Popover.Target>
      <Popover.Dropdown className="border border-line-2 bg-panel p-2.5">
        <SectionLabel>{msg("换一个 Agent")}</SectionLabel>
        <ul className="-mx-1 mb-3 flex max-h-60 flex-col overflow-y-auto">
          {agents.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => {
                  onAgent(a.id);
                  setOpen(false);
                }}
                className="flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-[12.5px] hover:bg-hover"
              >
                <AgentAvatar agent={a} size={18} />
                <span className="min-w-0 truncate">{a.name}</span>
                <span className="shrink-0 text-text-3">· {a.providerName}</span>
                {a.id === agent?.id && (
                  <IconCheck size={13} className="ml-auto shrink-0 text-purple" />
                )}
              </button>
            </li>
          ))}
        </ul>

        <SectionLabel>{msg("这一轮用的模型")}</SectionLabel>
        <ModelInput
          value={draft}
          options={models}
          onChange={setModelDraft}
          onEnter={useForTurn}
          placeholder={
            models[0] ??
            (agent?.provider === "codex"
              ? "gpt-5.4"
              : agent?.provider === "claude"
                ? "claude-sonnet-4-6"
                : "kimi-k2")
          }
        />
        <div className="mt-1.5 flex items-center gap-2">
          <Button variant="secondary" size="xs" disabled={!draft.trim()} onClick={useForTurn}>
            {msg("只用于这一轮")}
          </Button>
          <Button variant="ghost" size="xs" disabled={!agent || !draft.trim()} onClick={saveModel}>
            {msg("设为 {0} 的默认模型", agent?.name ?? "")}
          </Button>
        </div>

        <SectionLabel>{msg("推理强度")}</SectionLabel>
        <div title={inert ? msg("{0} 没有推理强度参数", inert) : undefined}>
          {efforts.length > 4 ? (
            <Select
              size="xs"
              aria-label={msg("推理强度")}
              value={asValue(effort)}
              allowDeselect={false}
              comboboxProps={{ withinPortal: true }}
              data={efforts.map((e) => ({ value: asValue(e.value), label: msg(e.label) }))}
              onChange={(v) => v && pickEffort(v)}
            />
          ) : (
            <Segment
              value={asValue(effort)}
              onChange={pickEffort}
              items={efforts.map((e) => ({ value: asValue(e.value), label: msg(e.label) }))}
            />
          )}
        </div>
        {inert && (
          <p className="mt-1.5 text-[11.5px] leading-[1.5] text-text-3">
            {msg("{0} 的命令行没有推理强度参数，这个设置会被忽略。", inert)}
          </p>
        )}
        {agent && override.effort !== undefined && (
          <Button variant="ghost" size="xs" className="mt-1.5" onClick={saveEffort}>
            {msg("设为 {0} 的默认强度", agent.name)}
          </Button>
        )}

        {hasOverride(override) && (
          <div className="mt-3 border-t border-line-1 pt-2">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                onOverride({});
                setModelDraft(null);
              }}
            >
              {msg("恢复默认")}
            </Button>
          </div>
        )}
      </Popover.Dropdown>
    </Popover>
  );
}
