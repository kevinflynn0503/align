import { useRef, useState } from "react";

import { Button } from "../../components/primitives.js";
import { EventView } from "../../drawer/session/events/event-view.js";
import { msg } from "../../lib/i18n.js";
import { AttachmentStrip, useAttachments } from "../../shell/attachments.js";
import { Header } from "../../shell/TopBar.js";
import {
  conversationError,
  useConversationEditor,
  useConversationEvents,
  useConversations,
  useStore,
} from "../../store.js";
import { AgentReadState } from "./data-state.js";
import { useStickState } from "../../lib/use-stick-to-bottom.js";
import { JumpToLatest } from "../../components/message-actions.js";

/** Standalone 1-on-1 conversation screen with any project Agent (`conversation:<id>`). */
export function AgentConversationScreen({ id }: { id: string }) {
  const store = useStore();
  const collection = useConversations();
  const editor = useConversationEditor(id);
  const { events, live, stop, error: eventsError } = useConversationEvents(id);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const view = collection.items.find((item) => item.conversation.id === id);
  const actor = store.agents.find((agent) => agent.id === view?.conversation.agentId);
  const draft = editor.input?.draft ?? view?.conversation.draft ?? "";
  const visibleEvents = events.filter((ev) => ev.kind !== "usage");

  const { stick, away } = useStickState(listRef);

  const attached = useAttachments();
  const empty = !draft.trim() && attached.files.length === 0;

  const handleSend = async () => {
    if (empty || sending || live || attached.reading) return;
    stick();
    setSendError(null);
    setSending(true);
    // A message of only attachments still needs a sentence to carry them.
    const sentence = draft.trim() ? draft : msg("见附件");
    if (sentence !== draft) editor.session.change({ draft: sentence });
    try {
      await editor.send(attached.attachments);
      attached.clear();
    } catch (cause) {
      if (sentence !== draft) editor.session.change({ draft });
      setSendError(conversationError(cause));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <Header
        title={actor ? msg("与 {0} 对话", actor.name) : msg("智能体会话")}
        right={
          <Button variant="ghost" onClick={() => store.go(actor ? `agent:${actor.id}` : "agents")}>
            {msg("返回成员详情")}
          </Button>
        }
      />

      {(sendError || editor.error || collection.error || eventsError) && (
        <div role="alert" className="flex items-center gap-2 px-6 pt-2 text-[12px] text-red">
          <span className="min-w-0 break-words">
            {sendError ?? editor.error ?? collection.error ?? eventsError}
          </span>
          {sendError && (
            <Button variant="ghost" size="xs" disabled={sending} onClick={() => void handleSend()}>
              {msg("重试发送")}
            </Button>
          )}
        </div>
      )}

      {!view ? (
        <div className="p-6">
          <AgentReadState
            pending={collection.isPending}
            error={
              collection.error ??
              (collection.isPending ? null : msg("问题已不可用，本地草稿仍保留。"))
            }
            retry={collection.refetch}
          />
        </div>
      ) : (
        <>
          <div className="relative min-h-0 flex-1">
            <div ref={listRef} className="h-full overflow-y-auto px-6 pb-10 pt-4">
              <div className="mx-auto flex max-w-[740px] flex-col gap-4">
                {visibleEvents.map((ev, idx) => (
                  <EventView key={idx} e={ev} live={Boolean(live)} />
                ))}
              </div>
            </div>
            <JumpToLatest show={away} onJump={stick} />
          </div>

          <div className="shrink-0 border-t border-line-1 px-6 py-3">
            <AttachmentStrip attached={attached} className="mx-auto mb-2 max-w-[740px]" />
            <div className="mx-auto flex max-w-[740px] items-end gap-2">
              <textarea
                aria-label={msg("问题消息")}
                rows={2}
                value={draft}
                onChange={(e) => editor.session.change({ draft: e.currentTarget.value })}
                onPaste={(event) => void attached.onPaste(event)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={msg("输入问题，⌘Enter 发送…")}
                className="min-h-[60px] flex-1 resize-none rounded-lg border border-line-1 bg-panel px-3 py-2 text-[13px] text-text-1 outline-none focus:border-line-2"
              />
              {live && (
                <Button variant="secondary" onClick={() => void stop()}>
                  {msg("停止执行")}
                </Button>
              )}
              <Button
                variant="primary"
                disabled={empty || sending || Boolean(live)}
                onClick={() => void handleSend()}
              >
                {msg("发送问题")}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
