import { PersonalAppSandbox } from "@align/plugin-kernel/client";

import { msg } from "../../lib/i18n.js";
import { useThemeMode } from "../../lib/theme-mode.js";
import { useStore } from "../../store.js";
import { PersonalAppsScreen } from "../apps/index.js";
import { appBridge } from "../apps/bridge.js";

/**
 * A personal app where it is used. Embedded in a channel the app itself is the
 * whole content area — the channel's own bar above it carries the title and
 * the unpin action — and its `window.alignApp` calls go to the Host with the
 * channel as their default scope. Outside a channel it is the apps screen.
 */
export function PersonalAppMount({
  appId,
  channelId,
  embedded = false,
}: {
  appId: string;
  channelId?: string | undefined;
  embedded?: boolean | undefined;
}) {
  const s = useStore();
  const { resolved } = useThemeMode();

  if (!embedded) return <PersonalAppsScreen selectedAppId={appId} />;

  const app = s.personalApps.find((a) => a.manifest.id === appId);
  if (!app) {
    return (
      <div className="flex h-full items-center justify-center text-[13px] text-text-3">
        {msg("这个个人应用已不存在")}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-panel">
      <PersonalAppSandbox
        app={app}
        {...(channelId !== undefined ? { channelId } : {})}
        {...(s.project?.id !== undefined ? { projectId: s.project.id } : {})}
        theme={resolved}
        className="min-h-0 flex-1"
        onBridgeRequest={appBridge(s.personalAppRequest, app.manifest.id, channelId)}
      />
    </div>
  );
}
