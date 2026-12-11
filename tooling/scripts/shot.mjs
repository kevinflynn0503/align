/*
 * Development helper: open a URL in headless Chromium, optionally drive the
 * page with a script, and save a screenshot. Meant for the browser build of
 * the UI (`pnpm --filter @align/ui dev`), against the mock Host or the real
 * one served by `apps/desktop/scripts/browser-host.mjs`.
 *
 *   node tooling/scripts/shot.mjs <url> <out.png> [steps.mjs] [--width 1400] [--height 900] [--dark]
 *
 * `steps.mjs` default-exports `async (page) => {}` and receives the Playwright
 * page after the app has rendered; it may click, type, and wait. The page's
 * console errors are printed after the shot.
 */
import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  if (at < 0) return fallback;
  const value = args[at + 1];
  args.splice(at, 2);
  return value ?? true;
};
const width = Number(flag("width", 1400));
const height = Number(flag("height", 900));
const dark = flag("dark", false) !== false;
const [url, out = "/tmp/ui.png", stepsFile] = args.filter((a) => !a.startsWith("--"));
if (!url) {
  console.error("usage: node tooling/scripts/shot.mjs <url> <out.png> [steps.mjs]");
  process.exit(2);
}

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width, height },
  colorScheme: dark ? "dark" : "light",
  deviceScaleFactor: 2,
});
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(url);
await page.waitForTimeout(1200);
if (stepsFile) {
  const mod = await import(pathToFileURL(resolve(stepsFile)).href);
  await mod.default(page);
  await page.waitForTimeout(500);
}
await page.screenshot({ path: out });
console.log(`saved ${out}`);
if (errors.length) console.log("--- console errors ---\n" + errors.join("\n"));
await browser.close();
