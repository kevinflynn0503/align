import { IconArrowLeft, IconArrowRight, IconMessageCircle } from "@tabler/icons-react";
import { useState } from "react";

import { CliMark } from "../../components/brand.js";
import { AgentAvatar, Button } from "../../components/primitives.js";
import type { Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import { AgentSetup } from "../agents/setup.js";

/** The whole empty conversation is a way into a usable, project-bound Agent. */
export function CoordinatorSetup({
  onReady,
  onSaving,
  onCancel,
}: {
  onReady: () => void;
  onSaving: () => void;
  onCancel?: (() => void) | undefined;
}) {
  const s = useStore();
  const [agent, setAgent] = useState<Agent | null>(null);
  const [busy, setBusy] = useState(false);
  const existing = s.agents.filter((a) => !a.archived);
  return (
    <div className="h-full min-w-0 overflow-y-auto px-6 py-10 sm:px-10">
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-7">
        {onCancel && (
          <div>
            <Button
              variant="ghost"
              size="xs"
              disabled={busy}
              leftSection={<IconArrowLeft size={13} />}
              onClick={onCancel}
            >
              {msg("返回对话")}
            </Button>
          </div>
        )}
        <header className="flex flex-col items-start gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-tint-purple text-purple">
            <IconMessageCircle size={23} stroke={1.5} />
          </div>
          <div>
            <h1 className="min-w-0 truncate text-[26px] font-semibold tracking-[-0.02em]">
              {msg("连接你的总负责")}
            </h1>
            <p className="mt-2 max-w-[560px] text-[13px] leading-[1.8] text-text-2">
              {msg("和它讨论目标、整理工作，再一起推进。选择一个你已经在本机使用的 CLI 开始。")}
            </p>
          </div>
        </header>
        {existing.length > 0 && !agent && (
          <section aria-label={msg("使用已有 Agent")} className="flex min-w-0 flex-col gap-2">
            <p className="min-w-0 truncate text-[12px] font-medium text-text-3">
              {msg("使用已有 Agent")}
            </p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-2">
              {existing.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  disabled={busy}
                  aria-label={msg("使用 {0}", a.name)}
                  onClick={() => setAgent(a)}
                  className="flex min-w-0 items-center gap-2.5 rounded-xl border border-line-1 bg-panel px-3 py-3 text-left transition-colors hover:bg-hover"
                >
                  <AgentAvatar agent={a} size={28} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{a.name}</span>
                  <CliMark runtime={a.runtime} size={18} />
                  <IconArrowRight size={14} className="shrink-0 text-text-3" />
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="min-w-0 rounded-2xl border border-line-1 bg-panel p-5 sm:p-6">
          {agent && (
            <Button
              variant="ghost"
              size="xs"
              disabled={busy}
              className="mb-4"
              leftSection={<IconArrowLeft size={13} />}
              onClick={() => setAgent(null)}
            >
              {msg("连接新的 CLI")}
            </Button>
          )}
          <AgentSetup
            key={agent?.id ?? "new"}
            agent={agent}
            coordinator
            onSaved={onReady}
            onSavingChange={(saving) => {
              setBusy(saving);
              if (saving) onSaving();
            }}
          />
        </section>
      </div>
    </div>
  );
}
