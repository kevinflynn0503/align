import type { Event, WebContents, WebPreferences } from "electron";

/**
 * Allowed schemes for `<webview>` embeds (pinned `#频道` external web URLs and
 * sandboxed `align-app://` Personal Apps). `file:`, `javascript:`, `data:` and
 * credential-bearing URLs are unconditionally rejected.
 */
export function isAllowedWebviewUrl(value: string): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    if (url.protocol === "https:" || url.protocol === "http:") {
      return Boolean(url.hostname);
    }
    if (url.protocol === "align-app:") {
      return !url.port && Boolean(url.hostname) && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(url.hostname);
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Hardens every `<webview>` before attachment: strips preload scripts, forces
 * sandboxed context isolation with `nodeIntegration: false`, disables nested
 * webviews, and blocks disallowed target schemes.
 */
export function guardWebviewAttach(
  event: Pick<Event, "preventDefault">,
  webPreferences: WebPreferences,
  params: Readonly<Record<string, string>>,
): void {
  delete webPreferences.preload;
  delete (webPreferences as Record<string, unknown>)["preloadURL"];
  delete webPreferences.enableBlinkFeatures;

  webPreferences.nodeIntegration = false;
  webPreferences.nodeIntegrationInWorker = false;
  webPreferences.nodeIntegrationInSubFrames = false;
  webPreferences.contextIsolation = true;
  webPreferences.sandbox = true;
  webPreferences.webSecurity = true;
  webPreferences.allowRunningInsecureContent = false;
  webPreferences.experimentalFeatures = false;
  webPreferences.webviewTag = false;

  const src = params["src"] ?? "";
  if (!isAllowedWebviewUrl(src)) {
    event.preventDefault();
  }
}

export function installWebviewSecurityGuards(contents: WebContents): () => void {
  const onWillAttach = (
    event: Event,
    webPreferences: WebPreferences,
    params: Record<string, string>,
  ) => {
    guardWebviewAttach(event, webPreferences, params);
  };
  contents.on("will-attach-webview", onWillAttach);
  return () => {
    contents.off("will-attach-webview", onWillAttach);
  };
}

export function guardGuestWebviewContents(
  contents: WebContents,
  openExternal?: (url: string) => void,
): void {
  if (contents.getType() !== "webview") return;
  contents.on("will-navigate", (event, url) => {
    if (!isAllowedWebviewUrl(url)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isAllowedWebviewUrl(url) && /^https?:/i.test(url)) {
      openExternal?.(url);
    }
    return { action: "deny" };
  });
}
