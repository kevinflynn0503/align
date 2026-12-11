import { createContext, useContext } from "react";

/*
 * Whether the notification panel is open is the shell's own React state, not a
 * place: it is never a tab and never in the history. The shell provides it;
 * the strip's entry and a screen's bell read it from here.
 */

export interface NotificationsState {
  open: boolean;
  toggle(): void;
  close(): void;
}

const Ctx = createContext<NotificationsState>({ open: false, toggle: () => {}, close: () => {} });

export const NotificationsProvider = Ctx.Provider;
export const useNotificationsPanel = () => useContext(Ctx);
