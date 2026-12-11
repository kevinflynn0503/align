/*
 * Dev helper: load the mock dev server in a hidden Electron window,
 * optionally run a script in the page, and save a screenshot.
 *   pnpm exec electron dev/screenshot.cjs <out.png> [url] [script-file]
 *   SHOT_WIDTH / SHOT_HEIGHT override the 1400×900 window.
 */
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");

const [, , out = "/tmp/ui.png", url = "http://localhost:5180/", scriptFile] = process.argv;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: Number(process.env.SHOT_WIDTH ?? 1400),
    height: Number(process.env.SHOT_HEIGHT ?? 900),
    show: false,
    webPreferences: { offscreen: true },
  });
  const errors = [];
  win.webContents.on("console-message", (_e, level, message) => {
    if (level >= 2) errors.push(message);
  });
  await win.webContents.session.clearStorageData();
  try {
    await win.loadURL(url);
    await new Promise((r) => setTimeout(r, 1200));
    if (scriptFile) {
      const script = fs.readFileSync(scriptFile, "utf8");
      const result = await win.webContents.executeJavaScript(`(async () => { ${script} })()`, true);
      if (result !== undefined) console.log("script:", JSON.stringify(result));
      await new Promise((r) => setTimeout(r, 800));
    }
  } catch (error) {
    console.log("script error:", error.message);
  }
  const image = await win.webContents.capturePage();
  fs.writeFileSync(out, image.toPNG());
  const text = await win.webContents.executeJavaScript("document.body.innerText.slice(0, 1500)");
  console.log("--- innerText ---\n" + text);
  if (errors.length) console.log("--- console errors ---\n" + errors.join("\n"));
  app.quit();
});
