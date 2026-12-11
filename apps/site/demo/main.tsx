import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@align/ui/styles.css";

/*
 * The website's demo frame: the product's own workbench (`@align/ui`) driven by
 * the mock Host (`@align/mock`) — the same pair `pnpm --filter @align/ui dev`
 * and `apps/desktop/src/renderer/main.tsx` run. The site keeps no copy of
 * either; the frozen copies that used to live here drifted out of the product
 * and made every product picture on the page a picture of something else
 * (`.work/modules/site.md` §5).
 *
 * Query parameters pick the screen, its view, the file, the theme, the
 * language and the framing. Each frame installs its own in-memory storage, so
 * several demos on one page do not overwrite each other's starting point and
 * nothing a reader does here survives into the next visit.
 */

/** Sidebar destinations of the current shell; `view:<id>` is a project-defined view. */
const NAVS = [
  "project",
  "apps",
  "memories",
  "chat",
  "notes",
  "feedback",
  "space",
  "code",
  "tasks",
  "reqs",
  "bugs",
  "agents",
  "attention",
  "file",
  "settings",
  "ui-kit",
  "skills",
] as const;
const VIEWS = ["board", "list", "table", "tree"] as const;

type Nav =
  (typeof NAVS)[number] | `view:${string}` | `channel:${string}` | `personal-app:${string}`;
type View = (typeof VIEWS)[number];

const isNav = (value: string | null): value is Nav =>
  value !== null &&
  (NAVS.includes(value as (typeof NAVS)[number]) ||
    /^(?:view|channel|personal-app):[\w-]+$/.test(value));
const isView = (value: string | null): value is View => VIEWS.includes(value as View);

const params = new URLSearchParams(location.search);
const memory = new Map<string, string>();

const theme = params.get("theme");
if (theme === "light" || theme === "dark" || theme === "system") memory.set("align.theme", theme);
const lang = params.get("lang");
if (lang === "zh" || lang === "en") memory.set("align.lang", lang);

/*
 * The shell restores tabs, so a framed screen is one stored tab at one
 * location. An unknown `nav` is left out rather than guessed at: the shell then
 * opens its own home instead of a place that does not exist.
 */
const nav = params.get("nav");
if (isNav(nav)) {
  const view = params.get("view");
  const location_ = {
    nav,
    view: isView(view) ? view : "board",
    file: params.get("file"),
    panel: { kind: "none" },
  };
  memory.set(
    "align.ui",
    JSON.stringify({
      tabs: [{ id: "tab-site-demo", location: location_ }],
      activeTab: 0,
      recentTabs: ["tab-site-demo"],
    }),
  );
}

/*
 * `?lock=1`: the reader should stay on the screen the section is about, so the
 * frame opens with the directory collapsed. This uses the shell's own
 * remembered state; the previous hook was a CSS rule hiding `[data-sidebar]`,
 * an attribute the current UI does not have, so it had stopped doing anything.
 */
if (params.get("lock") !== null) memory.set("align.sidebar.collapsed", "1");
const cview = params.get("cview");
if (cview === "tree" || cview === "context" || cview === "board") {
  memory.set("align.channel.view", cview);
}

/*
 * Scroll chaining across the frame boundary: a wheel turn that nothing under
 * the pointer can absorb (no scrollable ancestor with room in that direction)
 * is handed to the page around the frame, so the site keeps scrolling.
 */
const canScroll = (el: Element | null, dy: number): boolean => {
  for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (!/(auto|scroll)/.test(style.overflowY) || node.scrollHeight <= node.clientHeight) continue;
    if (dy < 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight - 1)
      return true;
  }
  return false;
};
if (window.parent !== window) {
  window.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      if (canScroll(event.target as Element, event.deltaY)) return;
      window.parent.postMessage({ type: "align-demo-wheel", deltaY: event.deltaY }, "*");
    },
    { passive: true },
  );
}

const storage: Storage = {
  get length() {
    return memory.size;
  },
  key: (index) => [...memory.keys()][index] ?? null,
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, String(value)),
  removeItem: (key) => void memory.delete(key),
  clear: () => memory.clear(),
};
Object.defineProperty(window, "localStorage", { value: storage, configurable: true });

// Imported after the storage swap, so the store and the theme read this frame's
// starting point rather than the tab's.
const [{ Workbench }, { MockHost }] = await Promise.all([
  import("@align/ui"),
  import("@align/mock"),
]);

const tick = Number(params.get("tick"));
const host = new MockHost({
  seeded: params.get("empty") === null,
  stress: params.get("stress") !== null,
  locale: lang === "en" ? "en" : "zh",
  tickMs: Number.isFinite(tick) && params.get("tick") !== null ? tick : 900,
});

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing");
const reactRoot = createRoot(root);
reactRoot.render(
  <StrictMode>
    <Workbench host={host} />
  </StrictMode>,
);

window.addEventListener(
  "pagehide",
  () => {
    reactRoot.unmount();
    host.dispose();
  },
  { once: true },
);
