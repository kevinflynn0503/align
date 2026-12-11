import { createContext, useContext, type ReactNode } from "react";

export interface ShellContextValue {
  sidebarCollapsed: boolean;
  expandSidebar: () => void;
  channelChatOpen: boolean;
  toggleChannelChat: () => void;
  closeChannelChat: () => void;
  exitSettings: () => void;
}

const DEFAULT_SHELL: ShellContextValue = {
  sidebarCollapsed: false,
  expandSidebar: () => {},
  channelChatOpen: false,
  toggleChannelChat: () => {},
  closeChannelChat: () => {},
  exitSettings: () => {},
};

const ShellContext = createContext<ShellContextValue>(DEFAULT_SHELL);

export function ShellProvider({
  value,
  children,
}: {
  value: ShellContextValue;
  children: ReactNode;
}) {
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell(): ShellContextValue {
  return useContext(ShellContext);
}
