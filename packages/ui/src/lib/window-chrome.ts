import { TITLEBAR_HEIGHT } from "@align/contracts";

/*
 * Publishes the shared titlebar height as `--titlebar-height`; styles.css derives the sidebar's
 * top row, every title row and the expand button's line from it. Runs on import, before the
 * first paint.
 */
if (typeof document !== "undefined")
  document.documentElement.style.setProperty("--titlebar-height", `${TITLEBAR_HEIGHT}px`);
