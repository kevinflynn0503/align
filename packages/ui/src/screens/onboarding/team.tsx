import { IconChevronRight } from "@tabler/icons-react";

import { AgentAvatar, CliMark } from "../../components/primitives.js";
import type { Runtime } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { AgentModelPicker } from "../../components/pickers/agent-model-picker.js";
import { Card, setupDefaults, type AgentSetup } from "./guide.js";

/** One agent proposed for the channels, with the fields the person may change in place. */
export interface Member extends AgentSetup {
  key: string;
  name: string;
  role: "worker" | "reviewer";
  channelIds: string[];
  label: string;
  open: boolean;
}

const NAMES = ["Bob", "Cy", "Dee", "Eve", "Finn", "Gus", "Hana", "Ivy", "Jo"];

/** Two channels per agent, alternating CLIs; one reviewer on a different CLI from the lead. */
export function proposeTeam(
  channels: readonly { id: string; title: string }[],
  runtimes: readonly Runtime[],
  leadRuntime: string | undefined,
  taken: readonly string[],
): Member[] {
  if (!runtimes.length) return [];
  const names = NAMES.filter((n) => !taken.includes(n));
  const lead = runtimes.find((r) => r.id === leadRuntime) ?? runtimes[0]!;
  const other = runtimes.find((r) => r.id !== lead.id) ?? lead;
  const members: Member[] = [];
  for (let i = 0; i < channels.length; i += 2) {
    const group = channels.slice(i, i + 2);
    const runtime = members.length % 2 === 0 ? lead : other;
    members.push({
      key: `m${i}`,
      name: names[members.length] ?? `Agent ${members.length + 1}`,
      role: "worker",
      runtime: runtime.id,
      ...setupDefaults(runtime),
      channelIds: group.map((c) => c.id),
      label: group.map((c) => c.title).join("、"),
      open: false,
    });
  }
  members.push({
    key: "review",
    name: names[members.length] ?? "Reviewer",
    role: "reviewer",
    runtime: other.id,
    ...setupDefaults(other),
    channelIds: [],
    label: msg("代码审查"),
    open: false,
  });
  return members;
}

export function TeamCard({
  team,
  runtimes,
  onChange,
}: {
  team: readonly Member[];
  runtimes: readonly Runtime[];
  onChange: (key: string, patch: Partial<Member>) => void;
}) {
  const runtimeOf = (id: string) => runtimes.find((r) => r.id === id);
  return (
    <Card label={msg("智能体")}>
      {team.map((m, idx) => (
        <div
          key={m.key}
          className={cn("flex flex-col gap-2 px-2.5 py-2.5", idx > 0 && "border-t border-line-1")}
        >
          <button
            type="button"
            aria-expanded={m.open}
            onClick={() => onChange(m.key, { open: !m.open })}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <AgentAvatar agent={undefined} size={22} />
            <span className="shrink-0 text-[13px] font-medium text-text-1">{m.name}</span>
            <span className="min-w-0 flex-1 truncate text-[12px] text-text-3">{m.label}</span>
            <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-text-2">
              <CliMark runtime={m.runtime} size={13} />
              {m.model || runtimeOf(m.runtime)?.name}
            </span>
            <IconChevronRight
              size={13}
              className={cn("shrink-0 text-text-3 transition-transform", m.open && "rotate-90")}
            />
          </button>
          {m.open && (
            <div className="pl-[32px] pt-1">
              <AgentModelPicker
                value={m}
                runtimes={runtimes}
                onChange={(c) => onChange(m.key, c)}
              />
            </div>
          )}
        </div>
      ))}
    </Card>
  );
}
