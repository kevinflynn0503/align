import { IconX } from "@tabler/icons-react";
import { useEffect, useRef } from "react";

import { JumpToLatest } from "../../components/message-actions.js";
import { AgentAvatar, IconButton } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useStickState } from "../../lib/use-stick-to-bottom.js";
import { CoordinatorTurns, type useCoordinatorChat } from "../coordinator/chat.js";
import { CoordinatorComposer } from "../coordinator/composer.js";
import { CoordinatorSetup } from "../coordinator/setup.js";

/**
 * The project's coordinator conversation as a right-hand pane beside the
 * project page. The state (turns, send path) belongs to the page, so a message
 * typed into the floating composer lands here the moment the pane opens.
 */
export function CoordinatorPane({
  chat,
  onClose,
}: {
  chat: ReturnType<typeof useCoordinatorChat>;
  onClose: () => void;
}) {
  const { s, coordinator, shown, activeRun, liveRun, pending, send, accept } = chat;
  const box = useRef<HTMLDivElement>(null);
  const { stick, away } = useStickState(box);
  useEffect(() => {
    if (pending) stick();
  }, [pending, stick]);

  return (
    <aside
      aria-label={msg("总负责对话")}
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-panel"
    >
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line-1 px-4">
        <div className="flex min-w-0 items-center gap-2">
          {coordinator && <AgentAvatar agent={coordinator} size={20} badge={false} />}
          <span className="min-w-0 truncate text-[13px] font-medium text-text-1">
            {coordinator?.name ?? msg("总负责")}
          </span>
        </div>
        <IconButton label={msg("关闭对话")} onClick={onClose}>
          <IconX size={14} />
        </IconButton>
      </div>
      {coordinator ? (
        <>
          <div className="relative min-h-0 flex-1">
            <div ref={box} className="h-full overflow-y-auto">
              <div className="flex min-h-full flex-col gap-4 px-4 pb-8 pt-4">
                {shown.length === 0 && (
                  <p className="px-2 pt-16 text-center text-[12.5px] leading-relaxed text-text-3">
                    {msg("描述一个目标，{0} 会读上下文、拆任务并推荐负责人。", coordinator.name)}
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
          <div className="shrink-0 border-t border-line-1 p-3">
            <CoordinatorComposer
              onSend={send}
              initialText={s.chatDraft}
              onDraftChange={s.setChatDraft}
              agent={coordinator}
              running={Boolean(activeRun)}
              onStop={activeRun ? () => s.stopRun(activeRun.id) : undefined}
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
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <CoordinatorSetup
            key={s.project?.repoRoot ?? "project"}
            onSaving={() => {}}
            onReady={() => {}}
          />
        </div>
      )}
    </aside>
  );
}
