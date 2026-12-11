import { SkillsCatalog } from "../../components/skills-catalog.js";
import { Collapse, Select, Textarea } from "@mantine/core";
import { IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import { useState } from "react";

import { Segment } from "../../components/primitives.js";
import { runtimeConnectionLabel } from "../../components/runtime-lines.js";
import { type AgentRole, ROLE_WORD, RUNTIME_STATUS, type Runtime } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { effortsForModel, serviceTiersForModel } from "./model-options.js";

export interface AgentDraft {
  name: string;
  description: string;
  avatar: import("@align/contracts").AgentAvatarConfig | null;
  runtime: string;
  model: string;
  instructions: string;
  isolation: "worktree" | "shared";
  effort: string;
  serviceTier: string;
  role: AgentRole;
  mcp?: import("@align/contracts").AgentMcpConfig;
  disabledRuntimeSkills?: readonly import("@align/contracts").NativeSkillRef[];
  skills: string[];
  maxConcurrent?: number;
  envRefs?: Readonly<Record<string, string>>;
}

const ROLES: AgentRole[] = ["worker", "coordinator", "reviewer"];

export function SetupOptions({
  draft,
  runtime,
  variants,
  coordinator,
  change,
  pickRuntime,
}: {
  draft: AgentDraft;
  runtime: Runtime | undefined;
  variants: Runtime[];
  coordinator: boolean;
  change: (patch: Partial<AgentDraft>) => void;
  pickRuntime: (id: string) => void;
}) {
  const [opened, setOpened] = useState(false);
  const efforts = effortsForModel(runtime, draft.model);
  const serviceTiers = serviceTiersForModel(runtime, draft.model);
  const isCoordinator = coordinator || draft.role === "coordinator";
  return (
    <div className="border-t border-line-1 pt-3">
      <button
        type="button"
        aria-expanded={opened}
        onClick={() => setOpened(!opened)}
        className="flex h-8 min-w-0 w-full items-center gap-1.5 rounded-md px-1 text-left text-[12.5px] text-text-2 transition-colors hover:bg-hover"
      >
        {opened ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        <span className="min-w-0 truncate font-medium">{msg("更多设置")}</span>
        <span className="min-w-0 flex-1 truncate text-right text-[11.5px] text-text-3">
          {msg("角色、工作区与 Skill")}
        </span>
      </button>
      <Collapse expanded={opened} keepMountedMode="display-none">
        <div className="flex flex-col gap-4 pt-3">
          {variants.length > 1 && (
            <Select
              label={msg("连接方式")}
              data={variants.map((r) => ({
                value: r.id,
                label: `${runtimeConnectionLabel(r)} · ${msg(RUNTIME_STATUS[r.status].label)}`,
              }))}
              value={draft.runtime}
              onChange={(value) => value && pickRuntime(value)}
              allowDeselect={false}
              comboboxProps={{ withinPortal: true }}
            />
          )}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-4">
            {!coordinator && (
              <div className="flex min-w-0 flex-col gap-1.5">
                <p className="min-w-0 truncate text-[12px] font-medium">{msg("角色")}</p>
                <Segment
                  value={draft.role}
                  onChange={(role) => change({ role })}
                  items={ROLES.map((r) => ({ value: r, label: msg(ROLE_WORD[r]) }))}
                />
              </div>
            )}
            {!isCoordinator && (
              <div className="flex min-w-0 flex-col gap-1.5">
                <p className="min-w-0 truncate text-[12px] font-medium">{msg("工作区")}</p>
                <Segment
                  value={draft.isolation}
                  onChange={(isolation) => change({ isolation })}
                  items={[
                    { value: "worktree", label: msg("独立 worktree") },
                    { value: "shared", label: msg("直接在仓库里") },
                  ]}
                />
              </div>
            )}
            {efforts.length > 0 || draft.effort ? (
              <Select
                label={msg("推理强度")}
                data={[...new Set([...efforts, ...(draft.effort ? [draft.effort] : [])])]}
                value={draft.effort || null}
                onChange={(effort) => change({ effort: effort ?? "" })}
                clearable
                placeholder={msg("默认")}
                comboboxProps={{ withinPortal: true }}
              />
            ) : null}
            {serviceTiers.length > 0 || draft.serviceTier ? (
              <Select
                label={msg("执行档位")}
                data={[
                  ...serviceTiers.map((tier) => ({
                    value: tier.id,
                    label: tier.description ? `${tier.name} · ${tier.description}` : tier.name,
                  })),
                  ...(draft.serviceTier &&
                  !serviceTiers.some((tier) => tier.id === draft.serviceTier)
                    ? [{ value: draft.serviceTier, label: draft.serviceTier }]
                    : []),
                ]}
                value={draft.serviceTier || null}
                onChange={(serviceTier) => change({ serviceTier: serviceTier ?? "" })}
                clearable
                placeholder={msg("默认")}
                comboboxProps={{ withinPortal: true }}
              />
            ) : null}
          </div>
          <p className="-mt-2 text-[11.5px] leading-relaxed text-text-3">
            {msg("推理强度原样传给命令行；留空用该 CLI 的默认值")}
          </p>
          <Textarea
            label={msg("给它的说明")}
            placeholder={msg("它负责什么、改动前先读什么、不该碰什么…")}
            autosize
            minRows={2}
            value={draft.instructions}
            onChange={(event) => change({ instructions: event.currentTarget.value })}
          />
          <SkillsCatalog selected={draft.skills} onChange={(skills) => change({ skills })} />
        </div>
      </Collapse>
    </div>
  );
}
