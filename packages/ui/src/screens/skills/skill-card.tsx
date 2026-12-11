// Profile information composition reference: Multica 00e24a8
// packages/views/skills/components/skill-detail-page.tsx (SkillIdentity and UsedByList).
import type { SkillLibraryEntry } from "@align/contracts";
import { IconArrowUpRight, IconSparkles, IconLink } from "@tabler/icons-react";
import { AgentAvatar, Card } from "../../components/primitives.js";
import type { Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { skillSourceLabel } from "./source-label.js";

export function SkillCard({
  item,
  agents,
  repoRoot,
  open,
}: {
  item: SkillLibraryEntry;
  agents: readonly Agent[];
  repoRoot: string | undefined;
  open: () => void;
}) {
  const source = skillSourceLabel(item.lock.source);
  const unavailable = item.status !== "ready";
  const status = unavailable
    ? msg("失效")
    : item.lock.modifiedFromRevision
      ? msg("已本地修改")
      : msg("已固定版本");
  const tone = unavailable
    ? "bg-tint-red text-red"
    : item.lock.modifiedFromRevision
      ? "bg-tint-amber text-amber"
      : "bg-block text-text-3";
  const bindings = [
    ...new Map(
      (
        item.bindings ??
        item.boundAgentIds.map((agentId) => ({
          repoRoot,
          agentId,
          agentName: agents.find((agent) => agent.id === agentId)?.name ?? agentId,
        }))
      ).map((binding) => [`${binding.repoRoot}\n${binding.agentId}`, binding] as const),
    ).values(),
  ];
  const summary = bindings
    .map((binding) =>
      binding.repoRoot === repoRoot
        ? binding.agentName
        : `${binding.agentName} · ${binding.repoRoot}`,
    )
    .join("、");
  return (
    <Card
      aria-label={msg("打开 Skill：{0}", item.name)}
      onClick={open}
      className="group min-h-[258px] min-w-0 gap-4 p-5 hover:bg-panel-2"
    >
      <span className="flex min-w-0 items-start justify-between gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-tint-purple text-purple">
          <IconSparkles size={26} stroke={1.5} aria-hidden />
        </span>
        <span className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11px] ${tone}`}>
          {status}
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="min-w-0 truncate text-[17px] font-semibold" title={item.name}>
          {item.name}
        </span>
        <span
          className="line-clamp-3 min-h-[40px] min-w-0 break-words text-[13px] leading-5 text-text-3"
          title={item.description}
        >
          {item.description || msg("尚未填写用途")}
        </span>
        {item.reason && (
          <span
            className="line-clamp-2 min-w-0 break-words text-[12px] text-red"
            title={item.reason}
          >
            {item.reason}
          </span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-2 text-[12px] text-text-3" title={source}>
        <IconLink size={14} className="shrink-0" aria-hidden />
        <span className="min-w-0 truncate">{source}</span>
      </span>
      <span className="flex min-h-12 min-w-0 items-center gap-2 border-t border-line-1 pt-3">
        {bindings.length > 0 && (
          <span className="flex shrink-0 items-center -space-x-1">
            {bindings.slice(0, 3).map((binding) => {
              const agent =
                binding.repoRoot === repoRoot
                  ? agents.find((candidate) => candidate.id === binding.agentId)
                  : undefined;
              return (
                <span
                  key={`${binding.repoRoot}\n${binding.agentId}`}
                  className="shrink-0 rounded-full border border-line-1 bg-panel p-0.5"
                  title={binding.agentName}
                >
                  {agent ? (
                    <AgentAvatar agent={agent} size={22} badge={false} />
                  ) : (
                    <span className="grid size-[22px] min-w-0 place-items-center truncate rounded-full bg-block text-[10px] font-medium text-text-2">
                      {binding.agentName.slice(0, 1).toLocaleUpperCase()}
                    </span>
                  )}
                </span>
              );
            })}
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5" title={summary}>
          <span className="min-w-0 truncate text-[12px] text-text-2">
            {summary || msg("尚未关联")}
          </span>
          {bindings.length > 0 && (
            <span className="min-w-0 truncate text-[11px] tabular-nums text-text-3">
              {msg("{0} 个关联 Agent", bindings.length)}
            </span>
          )}
        </span>
        <IconArrowUpRight
          size={16}
          className="shrink-0 text-text-3 group-hover:text-purple"
          aria-hidden
        />
      </span>
    </Card>
  );
}
