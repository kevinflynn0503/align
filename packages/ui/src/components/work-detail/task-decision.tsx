import { IconPlayerPlay, IconPlayerStop, IconRefresh } from "@tabler/icons-react";

import type { Task } from "../../data/model.js";
import { useBusy } from "../../lib/busy.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import { Button } from "../primitives.js";

const ENDED = {
  stopped: () => msg("已停止"),
  interrupted: () => msg("中断"),
  failed: () => msg("失败"),
} as const;

/**
 * The one decision a task offers right now, given where it is: hand it to its
 * Agent, stop it, continue it, run it again. A change under review decides
 * itself in the 改动 pane, so nothing doubles it here.
 */
export function TaskDecision({ t }: { t: Task }) {
  const s = useStore();
  const { agent, label } = s.helpers.ownerOf(t);
  const { busy, start, finish } = useBusy(`${t.id}:${t.status}`);
  const blocked = t.dependencies?.filter((d) => !d.fulfilled) ?? [];
  const send = () => {
    start();
    void s.dispatch(t.id).finally(finish);
  };
  if (t.runLive)
    return (
      <Button variant="secondary" size="sm" onClick={() => s.stop(t.id)}>
        <IconPlayerStop size={13} /> {msg("停止")}
      </Button>
    );
  if (blocked.length)
    return (
      <Button variant="secondary" size="sm" disabled title={blocked.map((d) => d.title).join("、")}>
        {msg("等待前置完成")}
      </Button>
    );
  if (t.interrupted) {
    // Unfinished: say who worked on it last and how that ended; carry on in the same
    // conversation by default, or start over in a new one (architecture.md §1.2).
    const last = t.lastWork;
    const who = last ? (s.helpers.agentById(last.agentId)?.name ?? last.agentId) : undefined;
    const ended = last ? ENDED[last.outcome]() : undefined;
    return (
      <div className="flex min-w-0 items-center gap-2">
        {who && ended && (
          <span className="min-w-0 truncate text-[12px] text-text-3">
            {msg("上次：{0} · {1} · {2}", who, ended, last!.at)}
          </span>
        )}
        <Button variant="secondary" size="sm" disabled={busy} onClick={send}>
          {msg("重新开始")}
        </Button>
        <Button
          variant="primary"
          size="sm"
          loading={busy}
          onClick={() => {
            start();
            s.resumeRun(t.id);
          }}
        >
          <IconRefresh size={13} /> {msg("继续")}
        </Button>
      </div>
    );
  }
  if (t.status !== "done" && !(t.status === "review" && t.runId))
    return (
      <Button
        variant="primary"
        size="sm"
        loading={busy}
        className="max-w-[180px] overflow-hidden"
        title={agent ? msg("派给 {0}", label || agent.name) : msg("交给 Agent")}
        onClick={send}
      >
        <span className="truncate">
          {agent ? msg("派给 {0}", label || agent.name) : msg("交给 Agent")}
        </span>
        <IconPlayerPlay size={13} className="shrink-0" />
      </Button>
    );
  if (t.status === "done")
    return (
      <Button variant="secondary" size="sm" loading={busy} onClick={send}>
        <IconPlayerPlay size={13} /> {msg("重新执行")}
      </Button>
    );
  return null;
}
