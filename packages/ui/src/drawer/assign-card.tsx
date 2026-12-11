import { AgentAvatar } from "../components/primitives.js";
import type { Attention } from "../data/model.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "../store.js";

/**
 * Nobody owns a task something tried to wake (32 §8.1 rule 1). Picking an
 * agent writes it onto the task and dispatches it, which is the whole item:
 * there is nothing else to answer here.
 */
export function AssignPicker({ a }: { a: Attention }) {
  const s = useStore();
  const candidates = (a.candidates ?? []).flatMap((id) => {
    const agent = s.helpers.agentById(id);
    return agent ? [agent] : [];
  });
  if (candidates.length === 0)
    return <p className="text-[12px] text-text-3">{msg("还没有可用的 Agent，先去新建一个。")}</p>;
  return (
    <div className="flex flex-col gap-1.5">
      {candidates.map((agent) => (
        <button
          key={agent.id}
          type="button"
          onClick={() => s.resolve(a.id, agent.id)}
          className="flex h-8 items-center gap-2 rounded-lg bg-panel px-3 text-left text-[12.5px] transition-colors hover:bg-block"
        >
          <AgentAvatar agent={agent} size={18} />
          <span className="min-w-0 truncate">{agent.name}</span>
          <span className="flex-1" />
          <span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">
            {msg("交给它并派发")}
          </span>
        </button>
      ))}
    </div>
  );
}

/** The same picker as a card, for the task drawer where there is no item list around it. */
export function AssignCard({ taskId }: { taskId: string }) {
  const s = useStore();
  const item = s.attention.find((x) => x.kind === "assign" && x.task === taskId);
  if (!item) return null;
  return (
    <div className="mb-4 flex flex-col gap-2.5 rounded-xl border border-purple-border bg-purple-bg p-3">
      <p className="text-[13px] font-semibold">{item.title}</p>
      <p className="text-[12.5px] text-text-2">{item.why}</p>
      <AssignPicker a={item} />
    </div>
  );
}
