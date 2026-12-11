import { useChannelQuickContext } from "../../components/quick-actions.js";
import { FloatingComposer } from "../../components/floating-composer.js";
import type { Agent } from "../../data/model.js";
import { queueChannelMessage } from "../../lib/conversation-panes.js";
import { msg } from "../../lib/i18n.js";
import { CoordinatorComposer } from "../coordinator/composer.js";

/**
 * The channel page's conversation entry. What is typed is handed to the
 * channel pane, which opens its conversation and sends it, so the reply shows
 * up in the pane beside the work.
 */
export function ChannelFloatingComposer({
  channelId,
  channelTitle,
  agent,
  onOpenChat,
}: {
  channelId: string;
  channelTitle: string;
  agent: Agent | undefined;
  /** Opens the channel pane (the shell owns whether it is open). */
  onOpenChat: () => void;
}) {
  const context = useChannelQuickContext(channelId);
  return (
    <FloatingComposer>
      <CoordinatorComposer
        layout="pill"
        scenario="channel"
        quickContext={context}
        node={channelId}
        agent={agent}
        onSend={(text) => {
          queueChannelMessage(channelId, text);
          onOpenChat();
          return true;
        }}
        placeholder={
          agent
            ? msg("和 {0} 说点什么", agent.name)
            : msg("在 #{0} 中提问或安排工作，@ 可引用…", channelTitle)
        }
      />
    </FloatingComposer>
  );
}
