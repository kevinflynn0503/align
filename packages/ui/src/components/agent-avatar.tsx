import { createAvatar } from "@dicebear/core";
import { notionists } from "@dicebear/collection";
import { useMemo } from "react";

import type { Agent } from "../data/model.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";

import { CliMark } from "./brand.js";

const cache = new Map<string, string>();
function avatarUri(agent: Agent): string {
  const key = `${agent.id}:${agent.name}:${agent.tone.join(":")}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const uri = createAvatar(notionists, {
    seed: agent.name,
    backgroundColor: [agent.tone[0].slice(1)],
    radius: 50,
    scale: 96,
  }).toDataUri();
  cache.set(key, uri);
  return uri;
}

/** Illustrated avatar (DiceBear notionists) with the provider mark as a corner badge. */
export function AgentAvatar({
  agent,
  size = 22,
  badge = true,
  className,
}: {
  agent: Agent | undefined;
  size?: number;
  badge?: boolean;
  className?: string;
}) {
  const uri = useMemo(() => (agent && !agent.avatar ? avatarUri(agent) : null), [agent]);
  if (!agent) {
    return (
      <span
        style={{ width: size, height: size }}
        className={cn(
          "inline-block shrink-0 rounded-full border border-dashed border-text-4",
          className,
        )}
      />
    );
  }
  const badgeSize = Math.max(11, Math.round(size * 0.5));
  return (
    <span
      className={cn("relative inline-block shrink-0", className)}
      style={{ width: size, height: size }}
      title={`${agent.name} · ${agent.providerName}`}
    >
      {agent.avatar ? (
        <span
          className="grid size-full min-w-0 place-items-center truncate rounded-full bg-tint-purple text-purple"
          style={{
            fontSize: Math.max(
              10,
              Math.round(size * (agent.avatar.kind === "emoji" ? 0.65 : 0.42)),
            ),
          }}
        >
          {agent.avatar.value}
        </span>
      ) : (
        <img
          src={uri!}
          width={size}
          height={size}
          alt=""
          className="block rounded-full"
          draggable={false}
        />
      )}
      {badge && (
        <span
          // the panel-coloured border is what separates the mark from the face
          className="absolute grid place-items-center rounded-full border-[1.5px] border-panel bg-panel"
          style={{
            width: badgeSize,
            height: badgeSize,
            right: -badgeSize * 0.28,
            bottom: -badgeSize * 0.28,
          }}
        >
          <CliMark runtime={agent.runtime} size={Math.round(badgeSize * 0.78)} />
        </span>
      )}
    </span>
  );
}

/** Card footer signature: illustrated avatar + "Bob · Codex". Provider appears once (the badge). */
export function Signature({
  agent,
  size = 20,
  label,
}: {
  agent: Agent | undefined;
  size?: number;
  label?: string | undefined;
}) {
  if (!agent)
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-text-3">
        <AgentAvatar agent={undefined} size={size} />
        <span className="min-w-0 truncate">{label ?? msg("未指定")}</span>
      </span>
    );
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-[11.5px] text-text-2">
      <AgentAvatar agent={agent} size={size} />
      <span className="truncate">
        {label ?? agent.name} <span className="text-text-3">· {agent.providerName}</span>
      </span>
    </span>
  );
}

export function AvatarStack({ agents, size = 18 }: { agents: Agent[]; size?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center leading-none">
      {agents.map((a, i) => (
        <span
          key={a.id}
          style={{ marginLeft: i ? -size * 0.28 : 0, zIndex: agents.length - i }}
          className="inline-flex shrink-0 items-center justify-center rounded-full border-2 border-panel leading-none"
        >
          <AgentAvatar agent={a} size={size} badge={false} />
        </span>
      ))}
    </span>
  );
}
