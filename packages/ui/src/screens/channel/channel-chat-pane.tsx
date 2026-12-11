import { Menu, Tooltip } from "@mantine/core";
import { IconCheck, IconChevronDown, IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { ComposerModelMenu } from "../../components/composer-runtime-bar.js";
import { ComposerSendButton } from "../../components/composer-send-button.js";
import { QuickActions, useChannelQuickContext } from "../../components/quick-actions.js";
import { AgentAvatar, Button } from "../../components/primitives.js";
import type { Agent } from "../../data/model.js";
import { EventView } from "../../drawer/session/events/event-view.js";
import { takeChannelMessage, useHasChannelMessage } from "../../lib/conversation-panes.js";
import { msg } from "../../lib/i18n.js";
import { MentionPopover, useMention } from "../../shell/mention.js";
import { AttachmentStrip, useAttachments } from "../../shell/attachments.js";
import { ReferenceMenu } from "../../shell/reference-menu.js";
import {
  conversationError,
  useConversationEditor,
  useConversationEvents,
  useConversations,
  useStore,
} from "../../store.js";
import { RuntimeStatusChip } from "../settings/runtimes.js";
import { useStickState } from "../../lib/use-stick-to-bottom.js";
import { JumpToLatest } from "../../components/message-actions.js";

/**
 * Right-side split-pane Agent chat embedded directly inside `#频道` so users
 * converse with the channel's Agent alongside the work tree, context docs, and
 * blackboard without ever leaving the channel.
 */
export function ChannelChatPane({
  channelId,
  channelTitle,
  defaultAgent,
  onClose,
}: {
  channelId: string;
  channelTitle: string;
  defaultAgent: Agent | undefined;
  onClose: () => void;
}) {
  const s = useStore();
  const conversations = useConversations();
  const activeAgents = s.agents.filter((agent) => !agent.archived);
  const [selectedAgentId, setSelectedAgentId] = useState<string | undefined>(undefined);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const channelTitleRef = useRef(channelTitle);
  channelTitleRef.current = channelTitle;

  useEffect(() => {
    setSelectedAgentId(undefined);
  }, [channelId]);

  const currentAgent =
    (selectedAgentId ? activeAgents.find((agent) => agent.id === selectedAgentId) : undefined) ??
    defaultAgent ??
    activeAgents[0];

  useEffect(() => {
    let cancelled = false;
    setConversationId(null);
    setSendError(null);
    setOpening(true);
    setOpenError(null);
    void conversations
      .openForChannel(channelId, channelTitleRef.current, currentAgent?.id)
      .then((view) => {
        if (!cancelled) setConversationId(view.conversation.id);
      })
      .catch((cause) => {
        if (!cancelled) setOpenError(conversationError(cause));
      })
      .finally(() => {
        if (!cancelled) setOpening(false);
      });
    return () => {
      cancelled = true;
    };
    // Open or rebind whenever the channel or chosen agent changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, currentAgent?.id, s.project?.repoRoot]);

  const editor = useConversationEditor(conversationId ?? "");
  const { events, live, stop, error: eventsError } = useConversationEvents(conversationId ?? "");
  const visibleEvents = events.filter((event) => event.kind !== "usage");
  const view = conversationId
    ? conversations.items.find((item) => item.conversation.id === conversationId)
    : undefined;
  const draft = editor.input?.draft ?? view?.conversation.draft ?? "";

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const { stick, away } = useStickState(listRef);

  const setDraft = (next: string) => {
    if (!conversationId) return;
    editor.session.change({ draft: next });
  };

  const mention = useMention({
    node: channelId,
    text: draft,
    setText: setDraft,
    input: inputRef,
  });

  const insertRef = (ref: string) => {
    const next = draft.endsWith(" ") || draft === "" ? `${draft}${ref} ` : `${draft} ${ref} `;
    setDraft(next);
    inputRef.current?.focus();
  };

  const attached = useAttachments();
  const empty = !draft.trim() && attached.files.length === 0;

  const handleSend = async () => {
    stick();
    if (!conversationId || empty || sending || live || attached.reading) return;
    setSendError(null);
    setSending(true);
    // A message of only attachments still needs a sentence to carry them.
    const sentence = draft.trim() ? draft : msg("见附件");
    if (sentence !== draft) setDraft(sentence);
    try {
      await editor.send(attached.attachments);
      attached.clear();
    } catch (cause) {
      if (sentence !== draft) setDraft(draft);
      setSendError(conversationError(cause));
    } finally {
      setSending(false);
    }
  };

  // A quick action sends its own text and leaves whatever the person was typing in place.
  const sendQuick = async (text: string) => {
    if (!conversationId || sending || live) return;
    stick();
    setSendError(null);
    setSending(true);
    const prior = draft;
    try {
      editor.session.change({ draft: text });
      await editor.send();
      if (prior.trim()) editor.session.change({ draft: prior });
    } catch (cause) {
      editor.session.change({ draft: prior });
      setSendError(conversationError(cause));
    } finally {
      setSending(false);
    }
  };
  // A starter put in the box takes the cursor once it has landed.
  const takeFocus = useRef(false);
  const fillQuick = (opening: string) => {
    takeFocus.current = true;
    setDraft(opening);
  };
  useEffect(() => {
    const el = inputRef.current;
    if (!takeFocus.current || !el || el.disabled) return;
    takeFocus.current = false;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [draft]);
  const quickContext = useChannelQuickContext(channelId);
  // A message typed into the page's floating composer waits for this pane's conversation.
  const queued = useHasChannelMessage(channelId);
  const ready = Boolean(view) && !sending && !live;
  useEffect(() => {
    if (!queued || !ready) return;
    const text = takeChannelMessage(channelId);
    if (text) void sendQuick(text);
    // `sendQuick` is rebuilt every render; the queue and readiness decide
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued, ready, channelId]);

  const runtimeStatus = currentAgent
    ? (s.runtimes.find((r) => r.id === currentAgent.runtime)?.status ?? "unprobed")
    : "unprobed";

  return (
    <aside
      aria-label={msg("频道对话")}
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-panel"
    >
      {/* Split-Pane Header */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line-1 px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {currentAgent ? (
            activeAgents.length > 1 ? (
              <Menu position="bottom-start" width={236} offset={4} withinPortal>
                <Menu.Target>
                  <button
                    type="button"
                    className="inline-flex h-7 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-left transition-colors hover:bg-hover"
                  >
                    <AgentAvatar agent={currentAgent} size={20} badge={false} />
                    <span className="min-w-0 truncate text-[13px] font-medium text-text-1">
                      {currentAgent.name}
                    </span>
                    <IconChevronDown size={13} className="shrink-0 text-text-3" />
                  </button>
                </Menu.Target>
                <Menu.Dropdown className="max-h-60 overflow-y-auto">
                  <Menu.Label>{msg("选择本频道对话成员")}</Menu.Label>
                  {activeAgents.map((agent) => {
                    const picked = agent.id === currentAgent.id;
                    const status =
                      s.runtimes.find((r) => r.id === agent.runtime)?.status ?? "unprobed";
                    return (
                      <Menu.Item
                        key={agent.id}
                        leftSection={<AgentAvatar agent={agent} size={18} badge={false} />}
                        rightSection={
                          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
                            <RuntimeStatusChip status={status} />
                            {picked && <IconCheck size={12} className="text-purple" />}
                          </span>
                        }
                        onClick={() => setSelectedAgentId(agent.id)}
                      >
                        <span className="block min-w-0 truncate text-[12.5px] text-text-1">
                          {agent.name}
                        </span>
                      </Menu.Item>
                    );
                  })}
                </Menu.Dropdown>
              </Menu>
            ) : (
              <div className="flex min-w-0 items-center gap-1.5">
                <AgentAvatar agent={currentAgent} size={20} badge={false} />
                <span className="min-w-0 truncate text-[13px] font-medium text-text-1">
                  {currentAgent.name}
                </span>
              </div>
            )
          ) : (
            <span className="min-w-0 truncate text-[13px] font-medium text-text-1">
              {msg("频道对话")}
            </span>
          )}
          <span className="min-w-0 truncate text-[11.5px] text-text-3">#{channelTitle}</span>
          <RuntimeStatusChip status={runtimeStatus} />
        </div>

        <Tooltip label={msg("关闭频道对话")}>
          <button
            type="button"
            onClick={onClose}
            aria-label={msg("关闭频道对话")}
            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-text-3 hover:bg-hover hover:text-text-1"
          >
            <IconX size={14} />
          </button>
        </Tooltip>
      </div>

      {/* Messages Area */}
      <div className="relative min-h-0 flex-1">
        <div ref={listRef} className="h-full overflow-y-auto px-3.5 pb-8 pt-3">
          {(openError || sendError || editor.error || eventsError) && (
            <div
              role="alert"
              className="mb-3 rounded-lg border border-line-1 bg-tint-red px-3 py-2 text-[12px] text-red"
            >
              <p className="break-words">{openError ?? sendError ?? editor.error ?? eventsError}</p>
              {sendError && !openError && (
                <div className="mt-1.5">
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={sending}
                    onClick={() => void handleSend()}
                  >
                    {msg("重试发送")}
                  </Button>
                </div>
              )}
              {openError && (
                <div className="mt-1.5">
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setOpenError(null);
                      setOpening(true);
                      void conversations
                        .openForChannel(channelId, channelTitle, currentAgent?.id)
                        .then((next) => setConversationId(next.conversation.id))
                        .catch((cause) => setOpenError(conversationError(cause)))
                        .finally(() => setOpening(false));
                    }}
                  >
                    {msg("重试")}
                  </Button>
                </div>
              )}
            </div>
          )}

          {opening && visibleEvents.length === 0 ? (
            <p role="status" className="py-10 text-center text-[12px] text-text-3">
              {msg("加载中…")}
            </p>
          ) : visibleEvents.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-16 text-center">
              {currentAgent && <AgentAvatar agent={currentAgent} size={34} badge={false} />}
              <p className="text-[13px] font-medium text-text-1">
                {currentAgent
                  ? msg("在 #{0} 与 {1} 对话", channelTitle, currentAgent.name)
                  : msg("在 #{0} 开始对话", channelTitle)}
              </p>
              <p className="text-[12px] leading-relaxed text-text-3">
                {msg("直接围绕本频道的工作树、文档和任务讨论，不会跳离当前页面。")}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {visibleEvents.map((ev, idx) => (
                <EventView key={idx} e={ev} live={Boolean(live)} />
              ))}
            </div>
          )}
        </div>
        <JumpToLatest show={away} onJump={stick} />
      </div>

      {/* Compact Composer with inline runtime controls */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-line-1 p-3">
        <QuickActions
          scenario="channel"
          context={quickContext}
          busy={!conversationId || sending}
          replying={Boolean(live)}
          onSend={sendQuick}
          onFill={fillQuick}
        />
        <MentionPopover mention={mention}>
          <div className="flex flex-col rounded-xl border border-line-2 bg-panel-2 transition-colors focus-within:border-purple-border">
            <AttachmentStrip attached={attached} className="px-3 pt-2" />
            <textarea
              ref={inputRef}
              aria-label={msg("频道对话输入")}
              disabled={!conversationId || sending}
              value={draft}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
                mention.track();
              }}
              onSelect={mention.track}
              onClick={mention.track}
              onPaste={(event) => void attached.onPaste(event)}
              onKeyDown={(event) => {
                if (mention.onKeyDown(event)) return;
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void handleSend();
                }
              }}
              rows={1}
              placeholder={msg("在 #{0} 中提问或安排工作，@ 可引用…", channelTitle)}
              className="max-h-32 min-h-[34px] w-full resize-none bg-transparent px-3 pb-1 pt-2 text-[12.5px] leading-[20px] text-text-1 outline-none [field-sizing:content] placeholder:text-text-3"
            />
            <div className="flex min-w-0 items-center justify-between gap-1.5 px-1.5 pb-1.5 pt-0.5">
              <div className="flex min-w-0 flex-1 items-center gap-0.5">
                <ReferenceMenu node={channelId} onPick={insertRef} />
              </div>
              <div className="flex min-w-0 items-center gap-1">
                <ComposerModelMenu agent={currentAgent} />
                {/* A question takes one turn at a time: while it answers, a
                    typed draft waits here and sends once the reply is done. */}
                <ComposerSendButton
                  running={Boolean(live)}
                  empty={empty}
                  canSend={Boolean(conversationId) && !empty && !sending && !live}
                  onSend={() => void handleSend()}
                  onStop={() => void stop()}
                  hint={live ? msg("回复完成后可发送") : undefined}
                  size={14}
                />
              </div>
            </div>
          </div>
        </MentionPopover>
      </div>
    </aside>
  );
}
