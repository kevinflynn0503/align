import { useRef, useState } from "react";

import { ComposerModelMenu } from "../../components/composer-runtime-bar.js";
import { ComposerSendButton } from "../../components/composer-send-button.js";
import { JumpToLatest } from "../../components/message-actions.js";
import { AgentAvatar } from "../../components/primitives.js";
import { EventView } from "../../drawer/session/events/event-view.js";
import { msg } from "../../lib/i18n.js";
import { useStickState } from "../../lib/use-stick-to-bottom.js";
import { AttachmentStrip, useAttachments } from "../../shell/attachments.js";
import { TopBar } from "../../shell/TopBar.js";
import { useDeskChat } from "../../store.js";

/**
 * The front desk's conversation: one Agent for the whole machine, one long conversation across
 * projects (architecture.md §1.2). A project's own lead is talked to on that project's page.
 */
export function DeskScreen() {
  const desk = useDeskChat();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { stick, away } = useStickState(listRef);
  const attached = useAttachments();
  const visible = desk.events.filter((event) => event.kind !== "usage");
  const live = desk.liveRunId !== null;
  const empty = !draft.trim() && attached.files.length === 0;

  const send = async () => {
    if (empty || sending || live || attached.reading || !desk.agent) return;
    stick();
    setSending(true);
    setSendError(null);
    const text = draft.trim() || msg("见附件");
    try {
      await desk.send(text, attached.attachments);
      setDraft("");
      attached.clear();
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  };

  const name = desk.agent?.name ?? msg("前台");
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <TopBar
        title={name}
        lead={desk.agent ? <AgentAvatar agent={desk.agent} size={22} badge={false} /> : undefined}
      />
      <div className="relative min-h-0 flex-1">
        <div ref={listRef} className="h-full overflow-y-auto">
          <div className="mx-auto flex max-w-[760px] flex-col gap-3.5 px-6 pb-10 pt-4">
            {(desk.error || sendError) && (
              <p
                role="alert"
                className="rounded-lg border border-line-1 bg-tint-red px-3 py-2 text-[12px] text-red"
              >
                {sendError ?? desk.error}
              </p>
            )}
            {!desk.loading && !desk.agent ? (
              <p className="py-16 text-center text-[13px] text-text-3">
                {msg("还没有选前台智能体。")}
              </p>
            ) : visible.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-16 text-center">
                {desk.agent && <AgentAvatar agent={desk.agent} size={34} badge={false} />}
                <p className="text-[13px] font-medium text-text-1">
                  {msg("和 {0} 说点什么", name)}
                </p>
                <p className="text-[12px] text-text-3">
                  {msg("前台能看到你所有的项目；具体项目里的事由那个项目的总负责去做。")}
                </p>
              </div>
            ) : (
              visible.map((event, i) => <EventView key={i} e={event} live={live} />)
            )}
          </div>
        </div>
        <JumpToLatest show={away} onJump={stick} />
      </div>
      <div className="mx-auto w-full max-w-[760px] shrink-0 px-6 pb-5">
        <div className="flex flex-col rounded-2xl border border-line-2 bg-panel-2 transition-colors focus-within:border-purple-border">
          <AttachmentStrip attached={attached} className="px-3 pt-2" />
          <textarea
            aria-label={msg("和 {0} 说点什么", name)}
            disabled={!desk.agent || sending}
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onPaste={(event) => void attached.onPaste(event)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void send();
              }
            }}
            rows={1}
            placeholder={msg("和 {0} 说点什么", name)}
            className="max-h-40 min-h-[40px] w-full resize-none bg-transparent px-3.5 pb-1 pt-2.5 text-[13px] leading-[20px] text-text-1 outline-none [field-sizing:content] placeholder:text-text-3"
          />
          <div className="flex min-w-0 items-center justify-end gap-1 px-2 pb-2">
            <ComposerModelMenu agent={desk.agent ?? undefined} />
            <ComposerSendButton
              running={live}
              empty={empty}
              canSend={Boolean(desk.agent) && !empty && !sending && !live}
              onSend={() => void send()}
              onStop={() => void desk.stop()}
              hint={live ? msg("回复完成后可发送") : undefined}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
