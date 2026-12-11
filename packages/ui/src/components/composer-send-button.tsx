import { Tooltip } from "@mantine/core";
import { IconArrowUp, IconPlayerStopFilled } from "@tabler/icons-react";

import { msg } from "../lib/i18n.js";

/**
 * The composer's one round action. While a turn runs and nothing is typed it
 * stops the turn; once there is something to send it sends. Stop and send are
 * never shown together.
 */
export function ComposerSendButton({
  running,
  empty,
  canSend,
  onSend,
  onStop,
  hint,
  size = 15,
}: {
  /** A turn is running (or waiting) and `onStop` can end it. */
  running: boolean;
  /** Nothing typed or pasted yet. */
  empty: boolean;
  /** Sending is possible right now (draft present, nothing in flight, allowed while running). */
  canSend: boolean;
  onSend: () => void;
  onStop?: (() => void) | undefined;
  hint?: string | undefined;
  size?: number;
}) {
  if (running && empty && onStop) {
    return (
      <Tooltip label={msg("停止当前执行")}>
        <button
          type="button"
          onClick={onStop}
          aria-label={msg("停止")}
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full bg-ink text-on-ink"
        >
          <IconPlayerStopFilled size={11} />
        </button>
      </Tooltip>
    );
  }
  return (
    <Tooltip label={hint ?? msg("发送")}>
      <button
        type="button"
        onClick={onSend}
        disabled={!canSend}
        aria-label={msg("发送")}
        className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full bg-ink text-on-ink disabled:cursor-default disabled:opacity-25"
      >
        <IconArrowUp size={size} stroke={2.2} />
      </button>
    </Tooltip>
  );
}
