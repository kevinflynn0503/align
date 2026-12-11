import type { Event, WebContents, WebContentsWillFrameNavigateEventParams } from "electron";

type NavigationEvent = Event<WebContentsWillFrameNavigateEventParams>;

function previewCapability(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1") return null;
    const parts = url.pathname.split("/");
    if (parts[1] !== "preview" || !parts[2]) return null;
    return `${url.origin}/preview/${parts[2]}`;
  } catch {
    return null;
  }
}

/** Prevents a preview subframe from navigating outside its unguessable Host capability. */
export function guardPreviewNavigation(event: NavigationEvent): void {
  if (event.isMainFrame || event.isSameDocument) return;
  const source = event.initiator?.url ?? event.frame?.url ?? "";
  const capability = previewCapability(source);
  if (capability && previewCapability(event.url) !== capability) event.preventDefault();
}

export function installPreviewNavigationGuard(contents: WebContents): () => void {
  contents.on("will-frame-navigate", guardPreviewNavigation);
  return () => contents.off("will-frame-navigate", guardPreviewNavigation);
}
