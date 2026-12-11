import type { Task } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { Composer } from "../../shell/Composer.js";
import { useStore, useTaskEvents } from "../../store.js";

import { SessionStatus } from "./status-bar.js";
import { Timeline } from "./timeline.js";

/** One task's conversation with its Agent, and the composer that continues it. */
export function SessionPane({ t, autoFocus = false }: { t: Task; autoFocus?: boolean }) {
  const s = useStore();
  const { agent } = s.helpers.ownerOf(t);
  const events = useTaskEvents(t.id);
  return (
    <>
      <Timeline t={t} events={events} />
      <SessionStatus t={t} events={events} />
      <div className="shrink-0 p-3">
        <Composer
          agent={agent}
          agents={s.agents.filter((a) => !a.archived)}
          onAgent={(id) => s.assign(t.id, id)}
          onSend={(text, override) => s.say(t.id, text, override)}
          placeholder={msg("对 {0} 说点什么，@ 可引用文件、任务或会话", agent?.name ?? "Agent")}
          node={t.node}
          dispatchHint={t.status === "todo"}
          autoFocus={autoFocus}
        />
      </div>
    </>
  );
}
