import { IconSettings } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { AgentAvatar, Button } from "../../components/primitives.js";
import { JumpToLatest } from "../../components/message-actions.js";
import { useStickState } from "../../lib/use-stick-to-bottom.js";
import { msg } from "../../lib/i18n.js";
import { Header } from "../../shell/TopBar.js";
import { openAgentTab } from "../agents/detail.js";
import { RuntimeStatusChip } from "../settings/runtimes.js";

import { CoordinatorTurns, useCoordinatorChat } from "./chat.js";
import { CoordinatorComposer } from "./composer.js";
import { CoordinatorSetup } from "./setup.js";

export { coordinatorOf } from "./who.js";

/** The conversation with the project's global Agent: describe a goal, watch it write the tree, undo what you dislike. */
export function CoordinatorScreen() {
  const { s, coordinator, shown, activeRun, liveRun, pending, send, accept } = useCoordinatorChat();
  // the receiver is fixed: the project's coordinator, or failing that the one Agent in that role
  const namedAgent = s.helpers.agentById(s.project?.coordinatorId);
  const named = namedAgent?.archived ? undefined : namedAgent;
  const fallback = s.agents.find((a) => !a.archived && a.role === "coordinator");
  // Keep this draft mounted if the Agent write succeeds before project binding.
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    if (!connecting && !named && fallback) s.updateProject({ coordinatorId: fallback.id });
    // only when the project or its roster changes; `s` is rebuilt every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [named?.id, fallback?.id, connecting]);
  const box = useRef<HTMLDivElement>(null);
  const { stick, away } = useStickState(box);
  // Sending pins the conversation to its end again.
  useEffect(() => {
    if (pending) stick();
  }, [pending, stick]);

  if (!coordinator || connecting) {
    return (
      <CoordinatorSetup
        key={s.project?.repoRoot ?? "project"}
        onSaving={() => setConnecting(true)}
        onReady={() => setConnecting(false)}
      />
    );
  }

  const coordinatorStatus =
    s.runtimes.find((r) => r.id === coordinator.runtime)?.status ?? "unprobed";
  const openAgentConfig = () => {
    openAgentTab("settings");
    s.go(`agent:${coordinator.id}`);
  };

  return (
    <div className="flex h-full flex-col">
      <Header
        title={coordinator.name}
        lead={<AgentAvatar agent={coordinator} size={22} />}
        right={
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-[12px] text-text-3">
              {coordinator.providerName}
              {coordinator.model ? ` · ${coordinator.model}` : ""}
            </span>
            <RuntimeStatusChip status={coordinatorStatus} />
            <Button
              variant="ghost"
              size="xs"
              leftSection={<IconSettings size={13} />}
              onClick={openAgentConfig}
            >
              {msg("配置")}
            </Button>
          </div>
        }
      />
      <div className="relative min-h-0 flex-1">
        <div ref={box} className="h-full overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-[860px] flex-col gap-5 px-8 pb-12 pt-6">
            {shown.length === 0 && (
              <p className="pt-28 text-center text-[13px] text-text-3">
                {coordinator
                  ? msg("描述一个目标，{0} 会读上下文、拆任务并推荐负责人。", coordinator.name)
                  : msg("描述一个目标，总负责会读上下文、拆任务并推荐负责人。")}
              </p>
            )}
            <CoordinatorTurns
              shown={shown}
              liveRunId={liveRun?.id}
              accept={accept}
              retry={(text) => void send(text)}
            />
          </div>
        </div>
        <JumpToLatest show={away} onJump={stick} />
      </div>

      <div className="mx-auto mb-5 w-full max-w-[860px] px-8">
        <CoordinatorComposer
          onSend={send}
          initialText={s.chatDraft}
          onDraftChange={s.setChatDraft}
          agent={coordinator}
          running={Boolean(activeRun)}
          onStop={activeRun ? () => s.stopRun(activeRun.id) : undefined}
          // A running turn takes follow-up messages (the Host delivers them
          // into it); a turn waiting on a card above is answered there.
          disabled={Boolean(activeRun?.waiting)}
          placeholder={
            liveRun
              ? msg("补充说明或调整方向，@ 可引用文件或任务")
              : activeRun?.waiting
                ? msg("前台正在等待你的处理")
                : msg("描述一个目标，@ 可引用文件或任务")
          }
          hint={
            liveRun
              ? msg("发送给正在处理的总负责")
              : activeRun?.waiting
                ? msg("请在上方卡片中处理后继续")
                : msg("按回车发送")
          }
        />
      </div>
    </div>
  );
}
