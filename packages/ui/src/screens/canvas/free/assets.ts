/*
 * Excalidraw fetches the fonts a drawing uses at runtime, from
 * `window.EXCALIDRAW_ASSET_PATH` first and its CDN (esm.sh) second. The fonts
 * ship with us instead — `packages/ui/public/excalidraw/fonts`, copied
 * verbatim from the package (third_party/README.md) — so a canvas renders the
 * same offline and inside the desktop app, whose content-security policy
 * allows no CDN at all.
 *
 * The path is absolute and derived from the page rather than `/excalidraw/`:
 * Excalidraw resolves a root-relative path against `location.origin`, which is
 * an empty `file://` in the packaged renderer. `document.baseURI` is right in
 * every host — the Vite dev server root, the desktop dev server and the
 * `file:` URL of the packaged app, next to whose index.html the public
 * directory is copied.
 *
 * This module is imported before `@excalidraw/excalidraw` on purpose: the
 * setting has to exist by the time Excalidraw builds its font registry.
 */

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[];
  }
}

export const EXCALIDRAW_ASSET_DIRECTORY = "excalidraw/";

if (
  typeof window !== "undefined" &&
  typeof document !== "undefined" &&
  !window.EXCALIDRAW_ASSET_PATH
)
  window.EXCALIDRAW_ASSET_PATH = new URL(EXCALIDRAW_ASSET_DIRECTORY, document.baseURI).href;
