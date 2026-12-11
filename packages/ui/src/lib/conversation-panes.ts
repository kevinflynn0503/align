import { useSyncExternalStore } from "react";

import { msg } from "./i18n.js";

/*
 * Two small pieces of window-level conversation state that the floating
 * composers, the sidebar and the conversation panes share:
 *  - whether the project page's coordinator pane is open (kept per window, so
 *    it is still open after a reload);
 *  - a message typed into a channel's floating composer, waiting for the
 *    channel pane to open its conversation and send it.
 */

/** What the sidebar and the project page put in the box to start a channel by talking. */
export const newChannelDraft = () => msg("新建一个频道：");

const KEY = "align.coordinator-pane";

function read(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

let coordinatorOpen = read();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function setCoordinatorPaneOpen(open: boolean): void {
  if (open === coordinatorOpen) return;
  coordinatorOpen = open;
  try {
    sessionStorage.setItem(KEY, open ? "1" : "0");
  } catch {
    // A window without storage forgets the choice on reload.
  }
  notify();
}

export function useCoordinatorPaneOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => coordinatorOpen,
    () => false,
  );
}

interface PendingChannelMessage {
  channelId: string;
  text: string;
}
let pendingChannel: PendingChannelMessage | null = null;

export function queueChannelMessage(channelId: string, text: string): void {
  pendingChannel = { channelId, text };
  notify();
}

/** The queued message for this channel, if any; taking it empties the queue. */
export function takeChannelMessage(channelId: string): string | undefined {
  if (pendingChannel?.channelId !== channelId) return undefined;
  const { text } = pendingChannel;
  pendingChannel = null;
  return text;
}

export function useHasChannelMessage(channelId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => pendingChannel?.channelId === channelId,
    () => false,
  );
}
