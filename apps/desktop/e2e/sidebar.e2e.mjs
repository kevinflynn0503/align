// Real-window journey for the sidebar and the window modes (flow-audit §2, §5).
// Launches the built desktop app (`electron-vite build` first) on its own temporary
// state directory with two throwaway repositories, walks the flows a person takes and
// saves a screenshot per step. Never connects to a Host a person is using.
//
//   node apps/desktop/e2e/sidebar.e2e.mjs [screenshot-dir]
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { _electron as electron } from "playwright";

/**
 * --screen: also run the checks that need the real screen and mouse (window controls read off
 * the screen, real clicks, double-click zoom). They take the front window and the pointer, so
 * run them only when nobody is using the machine. Without it the app stays off screen.
 */
const SCREEN = process.argv.includes("--screen");
const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = realpathSync(mkdtempSync(join(tmpdir(), "align-e2e-")));
const shots = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? join(base, "shots");
mkdirSync(shots, { recursive: true });

function repo(name) {
  const dir = join(base, name);
  mkdirSync(dir);
  execFileSync("git", ["init", "-q"], { cwd: dir });
  writeFileSync(join(dir, "README.md"), `# ${name}\n`);
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync(
    "git",
    ["-c", "user.name=e2e", "-c", "user.email=e2e@invalid", "commit", "-qm", "init"],
    {
      cwd: dir,
    },
  );
  return dir;
}

const noProxy = Object.fromEntries(
  ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY", "all_proxy"].map((k) => [
    k,
    "",
  ]),
);
const alpha = repo("alpha");
const beta = repo("beta");
const app = await electron.launch({
  cwd: desktop,
  // The journeys find controls by their Chinese names; with no saved language the UI follows
  // the system, so pin Chromium's locale instead of depending on the machine.
  args: [
    join(desktop, "out/main/index.js"),
    `--user-data-dir=${join(base, "userdata")}`,
    "--lang=zh-CN",
  ],
  env: {
    ...process.env,
    ...noProxy,
    ALIGN_STATE_DIR: join(base, "state"),
    // Unless --screen is passed, the app runs off screen and never takes focus or the mouse.
    ...(SCREEN ? {} : { ALIGN_BACKGROUND: "1" }),
  },
});

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};
let step = 0;
const win = await app.firstWindow();
const shot = (name) =>
  win.screenshot({ path: join(shots, `${String(++step).padStart(2, "0")}-${name}.png`) });
const sidebar = () => win.getByRole("complementary", { name: "项目导航" });
const pickFolder = (dir) =>
  app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] });
  }, dir);
const inGuide = () =>
  win
    .getByRole("button", { name: "退出引导" })
    .isVisible()
    .catch(() => false);
const visibleActions = (name) =>
  sidebar()
    .getByRole("group", { name: `${name} 的操作` })
    .getAttribute("data-visible");

// ---- window chrome geometry ------------------------------------------------------------
// One constant, `--titlebar-height`, is the whole top line: the title row, the sidebar's top
// row and the expand button are all centred on half of it, and the traffic lights are placed
// from the same number by the main process.
const geometry = () =>
  win.evaluate(() => {
    const H = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--titlebar-height"),
    );
    const shown = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    };
    const centre = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2;
    };
    const scope = document.querySelector("[data-guide-preview]") ?? document;
    const pageRow = [...scope.querySelectorAll("main [data-titlebar-row]")].find(shown);
    const sideRow = [
      ...document.querySelectorAll('aside[aria-label="项目导航"] [data-titlebar-row]'),
    ].find(shown);
    const expand = [...scope.querySelectorAll('[aria-label^="展开侧栏"]')].find(shown);
    const exitRow = document.querySelector("section [data-titlebar-row]");
    // The window controls' box, from the Window Controls Overlay CSS environment.
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;left:env(titlebar-area-x,0px);top:0;width:env(titlebar-area-width,0px);height:env(titlebar-area-height,0px);pointer-events:none";
    document.body.append(probe);
    const area = probe.getBoundingClientRect();
    probe.remove();
    const rowBottom = pageRow
      ? pageRow.getBoundingClientRect().bottom
      : sideRow
        ? sideRow.getBoundingClientRect().bottom
        : null;
    const clash = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (el.closest('[aria-label^="展开侧栏"]') || el.closest("[data-traffic-lights]")) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own && !(el instanceof SVGElement) && el.tagName !== "BUTTON") continue;
      if (!shown(el) || getComputedStyle(el).opacity === "0") continue;
      const r = el.getBoundingClientRect();
      // Below the title row is page, not titlebar.
      if (rowBottom !== null && r.top >= rowBottom - 0.5) continue;
      if (r.left < area.left && r.top < H && r.bottom > 0 && r.right > 0)
        clash.push(
          `${(el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 24)}@${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)}`,
        );
    }
    return {
      H,
      page: centre(pageRow),
      side: centre(sideRow),
      expand: centre(expand),
      exit: centre(exitRow),
      areaX: area.left,
      areaHeight: area.height,
      clash: clash.slice(0, 4),
    };
  });
const near = (a, b) => a !== null && Math.abs(a - b) <= 1;

// Where the native traffic lights really are: capture the screen under the window and scan for
// the red button.
/**
 * Screen reads and real mouse events only mean something while this window is in front; macOS
 * will not hand focus to a background app while a person is using the machine. Such checks are
 * reported as skipped then, never passed or failed.
 */
const inFront = async () =>
  SCREEN &&
  app.evaluate(({ app: electronApp, BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    electronApp.focus({ steal: true });
    w.show();
    w.moveTop();
    w.focus();
    return w.isFocused();
  });
const screenCheck = async (ok, what) => {
  if (await inFront()) check(ok, what);
  else console.log(`skip ${what} (window not in front: the screen is in use)`);
};
const trafficLightCentre = async (name) => {
  if (!SCREEN) return Number.NaN;
  const bounds = await app.evaluate(({ app, BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    app.focus({ steal: true });
    w.show();
    w.moveTop();
    return w.getBounds();
  });
  await win.waitForTimeout(800);
  const out = join(shots, `traffic-${name}.png`);
  execFileSync("screencapture", ["-x", "-R", `${bounds.x},${bounds.y},160,80`, out]);
  const scan = `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
scale = im.width / 160
ys = []
for y in range(im.height):
    for x in range(im.width):
        r, g, b = im.getpixel((x, y))
        if r > 200 and g < 110 and b < 110:
            ys.append(y)
print((min(ys) + max(ys)) / 2 / scale if ys else -1)
`;
  return Number(execFileSync("python3", ["-I", "-c", scan, out]).toString());
};

// Width of a panel over ~half a second: a smooth toggle passes through values between 0 and full.
const sampleWidth = (selector, ms = 600) =>
  win.evaluate(
    ({ selector, ms }) =>
      new Promise((resolve) => {
        const el = document.querySelector(selector);
        const widths = [];
        const t0 = performance.now();
        const tick = () => {
          widths.push(Math.round(el.getBoundingClientRect().width));
          if (performance.now() - t0 < ms) requestAnimationFrame(tick);
          else resolve(widths);
        };
        tick();
      }),
    { selector, ms },
  );
const animates = (widths) => {
  const full = Math.max(...widths);
  return widths.some((w) => w > 4 && w < full - 4);
};

// The page title's left edge and vertical centre while the sidebar toggles, one sample per frame.
const sampleTitle = (click, ms = 700) =>
  win
    .evaluate((ms) => {
      const pick = () => {
        const row = [...document.querySelectorAll("main [data-titlebar-row]")].find(
          (el) => el.getBoundingClientRect().width > 0,
        );
        return row?.querySelector("h1, h2, [data-page-title]") ?? null;
      };
      window.__titleSamples = new Promise((resolve) => {
        const out = [];
        const t0 = performance.now();
        const tick = () => {
          const el = pick();
          if (el) {
            const r = el.getBoundingClientRect();
            out.push({ t: performance.now() - t0, x: r.left, y: r.top + r.height / 2 });
          }
          if (performance.now() - t0 < ms) requestAnimationFrame(tick);
          else resolve(out);
        };
        tick();
      });
    }, ms)
    .then(async () => {
      await click();
      return win.evaluate(() => window.__titleSamples);
    });
// Monotonic towards `dir` (-1 left, +1 right), and no frame moves further than `maxStep`.
const smooth = (samples, dir, maxStep = 48) => {
  let back = 0;
  let step = 0;
  for (let i = 1; i < samples.length; i++) {
    const d = (samples[i].x - samples[i - 1].x) * dir;
    if (d < -0.5) back = Math.max(back, -d);
    step = Math.max(step, Math.abs(d));
  }
  return { ok: samples.length > 5 && back === 0 && step <= maxStep, back, step, n: samples.length };
};
const realClick = async (locator) => {
  if (!SCREEN) throw new Error("realClick needs --screen");
  const box = await locator.boundingBox();
  const frame = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getContentBounds(),
  );
  execFileSync("cliclick", [
    "c:" +
      Math.round(frame.x + box.x + box.width / 2) +
      "," +
      Math.round(frame.y + box.y + box.height / 2),
  ]);
};
const toggleAndSample = async (selector, click) => {
  const sampling = sampleWidth(selector);
  await click();
  return sampling;
};

try {
  // Empty window → open a repository → the guide.
  // ① Front desk: one recommended card, accept it.
  const useIt = win.getByRole("button", { name: "用这个" });
  await Promise.race([
    useIt.waitFor({ timeout: 90_000 }),
    win.getByText("打开本地仓库").first().waitFor({ timeout: 90_000 }),
  ]);
  if (await useIt.isVisible().catch(() => false)) {
    await shot("front-desk");
    await useIt.click();
    check(true, "front desk: the recommended agent is accepted with one click");
  }
  // ② First project.
  await win.getByText("打开本地仓库").first().waitFor({ timeout: 60_000 });
  await shot("first-project");
  await pickFolder(alpha);
  await win.getByText("打开本地仓库").first().click();
  await win.getByRole("button", { name: "退出引导" }).waitFor({ timeout: 60_000 });
  check(await inGuide(), "a new repository opens in the guide");
  // ③ Project setup: the step bar, with the coordinator created from the front desk.
  await win.getByText("读材料").first().waitFor({ timeout: 60_000 });
  check(await win.getByText("搭建").first().isVisible(), "project setup shows the step bar");
  await shot("guide");
  {
    const g = await geometry();
    const half = g.H / 2;
    check(near(g.exit, half), `guide: the guide column's top row centre ${g.exit} = ${half}`);
    check(
      g.clash.length === 0,
      `guide: nothing under the window controls (${g.clash.join(" | ")})`,
    );
    const lights = await trafficLightCentre("guide");
    await screenCheck(
      Math.abs(lights - half) <= 1,
      `guide: traffic lights centre ${lights} = ${half}`,
    );
  }
  // Until the guide is done, the right side says where to go instead of showing the workbench.
  check(
    await win.getByText("先在左侧完成配置").isVisible(),
    "guide: the right side shows the 'configure on the left' placeholder",
  );
  check(
    !(await sidebar()
      .isVisible()
      .catch(() => false)),
    "guide: the workbench is not shown before the guide is finished",
  );

  // Exit → workbench; switching there stays in the workbench.
  await win.getByRole("button", { name: "退出引导" }).click();
  await win.waitForTimeout(1500);
  check(!(await inGuide()), "exit leaves the guide");
  check(await sidebar().isVisible(), "after the guide the workbench appears");

  // The sidebar's project row: actions wait for hover.
  check((await visibleActions("alpha")) === "false", "project actions hidden at rest");
  await sidebar().getByRole("button", { name: "alpha", exact: true }).hover();
  check((await visibleActions("alpha")) === "true", "hovering the project shows its actions");

  // Adding a second project from the section + opens it in the workbench with a setup strip
  // (setting it up stays the person's call); no full guide.
  await pickFolder(beta);
  await sidebar().getByText("项目", { exact: true }).hover();
  await sidebar().getByRole("button", { name: "添加项目" }).click();
  await win.getByRole("menuitem", { name: "打开本地仓库…" }).click();
  await win.getByRole("status", { name: "搭建项目" }).waitFor({ timeout: 30_000 });
  check(!(await inGuide()), "a second project opens in the workbench, not the full guide");
  check(
    await win
      .getByRole("status", { name: "搭建项目" })
      .getByRole("button", { name: "让总负责搭建" })
      .isVisible(),
    "the setup strip offers to start",
  );
  await shot("second-project-strip");

  // The project page is where the project's agents are talked to: a floating composer.
  await sidebar().getByRole("button", { name: "alpha", exact: true }).click();
  const entry = win.getByRole("region", { name: "对话入口" });
  await entry.waitFor({ timeout: 15_000 });
  check(
    await entry.getByPlaceholder(/说点什么/).isVisible(),
    "project page shows the floating composer",
  );
  await shot("project-floating-composer");

  // + opens the project conversation with the draft ready (nothing is sent).
  // The project's + is a create menu: the default kind is a channel made through the conversation.
  await sidebar().getByRole("button", { name: "alpha", exact: true }).hover();
  await sidebar()
    .getByRole("group", { name: "alpha 的操作" })
    .getByRole("button", { name: "新建" })
    .click();
  await win.getByRole("menuitem", { name: /通过对话新建频道/ }).click();
  const pane = win.getByRole("complementary", { name: "总负责对话" });
  await pane.waitFor({ timeout: 15_000 });
  const draft = pane.getByRole("textbox");
  await win.waitForFunction(
    () => document.querySelector('[aria-label="总负责对话"] textarea')?.value === "新建一个频道：",
  );
  check(
    await draft.evaluate((el) => el === document.activeElement),
    "+ opens the project conversation with the new-channel draft focused",
  );
  await shot("project-conversation-draft");
  await pane.getByRole("button", { name: "关闭对话" }).click();
  await win.getByRole("region", { name: "对话入口" }).waitFor();

  // A channel exists once the coordinator makes one; stand in for its tool through the Host.
  await win.evaluate(async () => {
    const host = window.alignHost;
    const areas = await host.call("areas", []);
    const project = await host.call("project", []);
    const root = areas.find((a) => !a.parentId) ?? areas[0];
    const scope =
      project.workTypes?.find((t) => t.role === "scope")?.id ??
      project.workTypes?.find((t) => t.role !== "project" && t.role !== "task")?.id;
    await host.call("saveArea", [
      {
        id: "design",
        title: "设计",
        parentId: root?.id ?? null,
        owner: null,
        summary: "",
        paths: [],
        docs: [],
        ...(scope ? { workType: scope } : {}),
      },
    ]);
  });
  await sidebar().getByRole("button", { name: "# 设计" }).waitFor({ timeout: 15_000 });
  await shot("channel-created");

  // The channel page has the same floating composer; sending opens the channel pane.
  await sidebar().getByRole("button", { name: "# 设计" }).click();
  await win.getByRole("region", { name: "对话入口" }).waitFor({ timeout: 15_000 });
  check(true, "channel page shows the floating composer");
  await shot("channel-floating-composer");

  // Drive the real Host in the disposable project. No CLI or user account is involved.
  await win.evaluate(async () => {
    const host = window.alignHost;
    const agent = (id) => ({ kind: "agent", id });
    for (const [id, name, provider] of [
      ["lead", "Ada", "codex"],
      ["worker", "Codex", "codex"],
      ["docs", "Claude Code", "claude"],
      ["qa", "OpenCode", "codex"],
    ]) {
      await host.call("saveAgent", [
        { id, name, provider, model: "", instructions: "", isolation: "worktree" },
      ]);
    }
    const post = (kind, summary) =>
      host.call("postBoardEntry", [
        { scopeType: "channel", scopeId: "design", kind, summary, authorAgentId: "lead" },
      ]);
    await post("decision", "支付回调按订单号去重，每笔订单只发货一次。");
    const task = (title) =>
      host.call("createTask", [{ areaId: "design", title, assignee: agent("lead") }]);
    const update = (id, patch) => host.call("updateTask", [id, patch]);
    const a = await task("修复重复发货");
    const b = await task("补齐回调测试");
    await update(a.id, { assignee: agent("worker") });
    await update(b.id, { assignee: agent("docs") });
    await update(a.id, { status: "done" });
    await update(b.id, { assignee: agent("qa") });
    await update(b.id, { status: "done" });
    await post("digest", "支付回调的两项子任务都已完成。");
    await post("blocker", "导出文件默认保留多久？");
  });
  await win
    .getByRole("button", { name: /^黑板报/ })
    .first()
    .click();
  const log = win.getByRole("region", { name: "协同记录" });
  const links = log.getByRole("button", { name: "补齐回调测试" });
  await links.nth(3).waitFor({ timeout: 10000 });
  await win.waitForTimeout(400);
  await shot("blackboard-timeline");
  await log.getByRole("button", { name: "从早到晚" }).click();
  await log.getByRole("button", { name: "已完成" }).click();
  check(
    (await links.count()) === 1 && (await log.getByRole("article").count()) === 2,
    "only completed task changes remain",
  );
  await links.first().click();
  const history = win.getByRole("heading", { name: "协同记录" }).nth(1);
  await history.waitFor({ timeout: 6000 });
  await win.waitForTimeout(400);
  await shot("blackboard-detail");
  await win.keyboard.press("Escape");
  await history.waitFor({ state: "hidden", timeout: 6000 });
  check(
    (await links.count()) === 1 &&
      (await log.getByRole("button", { name: "最新在前" }).isVisible()),
    "return from task preserves order and filter",
  );
  await log.getByRole("button", { name: "全部" }).click();
  await win
    .getByRole("button", { name: /^工作树/ })
    .first()
    .click();

  // The chevron folds and unfolds the channels.
  await sidebar().getByRole("button", { name: "收起 alpha" }).click();
  check(
    await sidebar()
      .getByRole("button", { name: "# 设计" })
      .waitFor({ state: "hidden", timeout: 2_000 })
      .then(() => true)
      .catch(() => false),
    "chevron folds channels",
  );
  await shot("folded");
  await sidebar().getByRole("button", { name: "展开 alpha" }).click();
  check(
    await sidebar().getByRole("button", { name: "# 设计" }).isVisible(),
    "chevron unfolds channels",
  );

  // Project rows never change place while switching, not even for one frame: every order the
  // sidebar shows during the switches is recorded.
  await win.evaluate(() => {
    // every row of the sidebar, in order: a row that appears, leaves or moves is a jump
    const names = () =>
      [...document.querySelectorAll('aside[aria-label="项目导航"] button[aria-label]')]
        .map((b) => b.getAttribute("aria-label"))
        .join(",");
    window.__orders = new Set([names()]);
    window.__orderObserver = new MutationObserver(() => window.__orders.add(names()));
    window.__orderObserver.observe(document.body, { childList: true, subtree: true });
  });
  for (const name of ["beta", "alpha", "beta"]) {
    await sidebar().getByRole("button", { name, exact: true }).click();
    await win.waitForTimeout(1200);
  }
  const orders = await win.evaluate(() => {
    window.__orderObserver.disconnect();
    return [...window.__orders];
  });
  const projectsOf = (o) =>
    o
      .split(",")
      .filter((n) => n === "alpha" || n === "beta")
      .join(",");
  check(
    orders.every((o) => projectsOf(o) === "alpha,beta"),
    `switching projects keeps alpha above beta (${[...new Set(orders.map(projectsOf))].join(" | ")})`,
  );
  check(!(await inGuide()), "switching projects in the workbench stays in the workbench");
  // With both projects expanded, switching between them changes no row at all, in any frame.
  await win.evaluate(() => {
    // each row and where it sits on screen; hover-only actions are not rows
    const rows = () =>
      [...document.querySelectorAll('aside[aria-label="项目导航"] button[aria-label]')]
        .filter((b) => !/的选项$|^新建$|的操作$/.test(b.getAttribute("aria-label")))
        .map((b) => `${b.getAttribute("aria-label")}@${Math.round(b.getBoundingClientRect().top)}`)
        .join(",");
    window.__rows = new Set([rows()]);
    window.__rowObserver = new MutationObserver(() => window.__rows.add(rows()));
    window.__rowObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
    });
  });
  for (const name of ["alpha", "beta", "alpha"]) {
    await sidebar().getByRole("button", { name, exact: true }).click();
    await win.waitForTimeout(1200);
  }
  const rowLists = await win.evaluate(() => {
    window.__rowObserver.disconnect();
    return [...window.__rows];
  });
  check(
    rowLists.length === 1,
    `switching between expanded projects moves no row (${rowLists.join(" || ")})`,
  );
  // Several projects stay expanded: alpha was open when beta was chosen, so its channel shows.
  check(
    await sidebar()
      .getByRole("button", { name: "# 设计" })
      .isVisible()
      .catch(() => false),
    "the project left keeps its channels showing",
  );
  await shot("workbench-after-switch");

  // The front desk is its own Agent with its own conversation (architecture.md §1.2): its entry
  // sits above the projects and opens its conversation; the project's lead is a row under the
  // project and is never the front desk.
  const deskEntry = sidebar().getByRole("button", { name: /^前台 / });
  await deskEntry.waitFor({ timeout: 15_000 });
  const deskName = (await deskEntry.getAttribute("aria-label")).replace(/^前台 /, "");
  await deskEntry.click();
  await win.getByRole("textbox", { name: `和 ${deskName} 说点什么` }).waitFor({ timeout: 15_000 });
  check(true, `the front desk ${deskName} opens its own conversation`);
  await shot("front-desk-conversation");
  await sidebar().screenshot({
    path: join(shots, `${String(++step).padStart(2, "0")}-sidebar-rest.png`),
  });

  // The floating bar is only the input.
  check(
    (await win
      .getByRole("region", { name: "对话入口" })
      .getByRole("group", { name: "快捷操作" })
      .count()) === 0,
    "the floating composer has no prompt row above it",
  );

  // The chrome on each kind of page, with the sidebar open and collapsed: one line for the title
  // row, the sidebar's top row, the expand button and the traffic lights; nothing of the page
  // under the window controls; and the sidebar's collapse and expand animate.
  const pages = [
    [
      "channel",
      async () => {
        await sidebar().getByRole("button", { name: "alpha", exact: true }).click();
        await sidebar().getByRole("button", { name: "# 设计" }).click();
      },
    ],
    ["project", () => sidebar().getByRole("button", { name: "beta", exact: true }).click()],
    ["notes", () => sidebar().getByRole("button", { name: "笔记" }).click()],
    ["memories", () => sidebar().getByRole("button", { name: "记忆" }).click()],
    ["agents", () => sidebar().getByRole("button", { name: "Agents" }).click()],
    ["skills", () => sidebar().getByRole("button", { name: "Skills" }).click()],
    ["chat", () => sidebar().getByRole("button", { name: "Ada", exact: true }).first().click()],
  ];
  let measuredLights = false;
  for (const [name, go] of pages) {
    if (name === "chat") {
      const ada = sidebar().getByRole("button", { name: "Ada", exact: true }).first();
      if (!(await ada.isVisible().catch(() => false))) {
        console.log("skip chat page (no coordinator conversation in this run's state)");
        continue;
      }
    }
    await go();
    await win.waitForTimeout(700);
    const g = await geometry();
    const half = g.H / 2;
    check(
      g.areaHeight === g.H,
      `${name}: the window controls' area is as tall as the titlebar (${g.areaHeight})`,
    );
    check(near(g.page, half), `${name}: title row centre ${g.page} = ${half}`);
    check(near(g.side, half), `${name}: sidebar top row centre ${g.side} = ${half}`);
    check(
      g.clash.length === 0,
      `${name}: nothing under the window controls (${g.clash.join(" | ")})`,
    );
    if (!measuredLights) {
      measuredLights = true;
      const lights = await trafficLightCentre("expanded");
      await screenCheck(Math.abs(lights - half) <= 1, `traffic lights centre ${lights} = ${half}`);
    }
    await win.screenshot({
      path: join(shots, `${String(++step).padStart(2, "0")}-expanded-${name}.png`),
    });

    let closingTitle = [];
    const closing = await toggleAndSample("#sidebar", async () => {
      closingTitle = await sampleTitle(() =>
        sidebar().getByRole("button", { name: "收起侧栏" }).click(),
      );
    });
    check(
      animates(closing),
      `${name}: collapsing the sidebar animates (${[...new Set(closing)].join(",")})`,
    );
    await win.waitForTimeout(400);
    {
      const m = smooth(closingTitle, -1);
      check(
        m.ok,
        `${name}: the title moves left in one motion on collapse (back ${m.back.toFixed(1)}px, max step ${m.step.toFixed(1)}px, ${m.n} frames)`,
      );
    }
    const c = await geometry();
    {
      const t = await win.evaluate(() => {
        const row = [...document.querySelectorAll("main [data-titlebar-row]")].find(
          (el) => el.getBoundingClientRect().width > 0,
        );
        const el = row?.querySelector("h1, h2, [data-page-title]");
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
      if (t !== null)
        check(near(c.expand, t), `${name}: expand button centre ${c.expand} = title centre ${t}`);
    }
    check(near(c.expand, half), `${name}: expand button centre ${c.expand} = ${half}`);
    check(near(c.page, half), `${name}: collapsed title row centre ${c.page} = ${half}`);
    check(
      c.clash.length === 0,
      `${name}: collapsed, nothing under the window controls (${c.clash.join(" | ")})`,
    );
    if (name === "channel") {
      // only the title row clears the window controls; the tab row under it stays flush left
      const inset = await win.evaluate(() => {
        const nav = document.querySelector('main nav[aria-label="频道置顶导航栏"]');
        const header = nav?.closest("header");
        if (!nav || !header) return null;
        return nav.getBoundingClientRect().left - header.getBoundingClientRect().left;
      });
      check(
        inset !== null && inset <= 24,
        `channel: collapsed, the tab row is flush left (${inset})`,
      );
    }
    if (name === "project") {
      const lights = await trafficLightCentre("collapsed");
      await screenCheck(
        Math.abs(lights - half) <= 1,
        `collapsed: traffic lights centre ${lights} = ${half}`,
      );
    }
    await win.screenshot({
      path: join(shots, `${String(++step).padStart(2, "0")}-collapsed-${name}.png`),
      clip: { x: 0, y: 0, width: 900, height: 120 },
    });
    let openingTitle = [];
    const opening = await toggleAndSample("#sidebar", async () => {
      openingTitle = await sampleTitle(() => win.getByRole("button", { name: /展开侧栏/ }).click());
    });
    check(
      animates(opening),
      `${name}: expanding the sidebar animates (${[...new Set(opening)].join(",")})`,
    );
    await sidebar().waitFor({ timeout: 5_000 });
    await win.waitForTimeout(400);
    {
      const m = smooth(openingTitle, 1);
      check(
        m.ok,
        `${name}: the title moves right in one motion on expand (back ${m.back.toFixed(1)}px, max step ${m.step.toFixed(1)}px, ${m.n} frames)`,
      );
    }
  }

  // A real OS click on the collapsed sidebar's expand button: a drag region stacked over it would
  // turn the click into a window drag, which synthetic clicks cannot show.
  await sidebar().getByRole("button", { name: "收起侧栏" }).click();
  await win.waitForTimeout(600);
  if (await inFront()) {
    await win.waitForTimeout(400);
    await realClick(win.getByRole("button", { name: /展开侧栏/ }));
    await win.waitForTimeout(900);
    check(
      await sidebar()
        .isVisible()
        .catch(() => false),
      "a real mouse click on the expand button brings the sidebar back",
    );
  } else {
    console.log("skip real click on the expand button (window not in front: the screen is in use)");
  }
  if (
    !(await sidebar()
      .isVisible()
      .catch(() => false))
  )
    await win.getByRole("button", { name: /展开侧栏/ }).click();
  await sidebar().waitFor({ timeout: 5_000 });
  await win.waitForTimeout(400);

  // Conversation panes slide too: the project's coordinator pane and a channel's chat pane.
  await sidebar().getByRole("button", { name: "beta", exact: true }).click();
  await win.waitForTimeout(600);
  const paneOpening = await toggleAndSample("#project-chat", () =>
    win.getByRole("button", { name: "展开对话" }).first().click(),
  );
  check(
    animates(paneOpening),
    `the project pane opens with a slide (${[...new Set(paneOpening)].join(",")})`,
  );
  await win.waitForTimeout(400);
  const paneClosing = await toggleAndSample("#project-chat", () =>
    win
      .getByRole("complementary", { name: "总负责对话" })
      .getByRole("button", { name: "关闭对话" })
      .click(),
  );
  check(
    animates(paneClosing),
    `the project pane closes with a slide (${[...new Set(paneClosing)].join(",")})`,
  );
  await win.waitForTimeout(400);
  await sidebar().getByRole("button", { name: "alpha", exact: true }).click();
  await sidebar().getByRole("button", { name: "# 设计" }).click();
  await win.getByRole("region", { name: "对话入口" }).waitFor({ timeout: 15_000 });
  const chatOpening = await toggleAndSample("#channel-chat", () =>
    win.getByTitle(/分屏/).first().click(),
  );
  check(
    animates(chatOpening),
    `the channel pane opens with a slide (${[...new Set(chatOpening)].join(",")})`,
  );
  await win.waitForTimeout(400);
  await shot("channel-pane-open");
  const chatClosing = await toggleAndSample("#channel-chat", () =>
    win.getByRole("button", { name: "关闭频道对话" }).click(),
  );
  check(
    animates(chatClosing),
    `the channel pane closes with a slide (${[...new Set(chatClosing)].join(",")})`,
  );
  await win.waitForTimeout(400);

  if (SCREEN) {
    // Double-clicking an empty part of the titlebar zooms the window like any macOS window: this is
    // the system's own behaviour for a drag region, driven here by a real mouse event.
    const before = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isMaximized(),
    );
    const spot = await win.evaluate(() => {
      const row = [...document.querySelectorAll("main [data-titlebar-row]")].find(
        (el) => el.getBoundingClientRect().width > 0,
      );
      const r = row.getBoundingClientRect();
      const y = r.top + r.height / 2;
      // The widest stretch of the row with nothing clickable under it.
      let best = { x: r.left + 40, width: 0 };
      let run = null;
      for (let x = Math.ceil(r.left); x < r.right; x += 4) {
        const hit = document.elementFromPoint(x, y);
        const free =
          hit &&
          row.contains(hit) &&
          !hit.closest("button,a,input,select,textarea,[role=button],[role=tab],h1");
        if (free) {
          run ??= x;
          if (x - run > best.width) best = { x: run + (x - run) / 2, width: x - run };
        } else run = null;
      }
      return { x: best.x, y, width: best.width };
    });
    const frame = await app.evaluate(({ app, BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0];
      app.focus({ steal: true });
      w.moveTop();
      return w.getContentBounds();
    });
    // A real mouse event goes to whatever window is in front: bring this one forward first.
    await app.evaluate(({ app: electronApp, BrowserWindow }) => {
      electronApp.focus({ steal: true });
      BrowserWindow.getAllWindows()[0].focus();
    });
    await win.waitForTimeout(500);
    execFileSync("cliclick", [
      "dc:" + Math.round(frame.x + spot.x) + "," + Math.round(frame.y + spot.y),
    ]);
    await win.waitForTimeout(1200);
    const after = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isMaximized(),
    );
    await screenCheck(
      before !== after,
      `double-clicking the titlebar toggles isMaximized (${before} -> ${after})`,
    );
  } else console.log("skip double-click zoom (needs --screen: real mouse events)");
} catch (error) {
  failures.push(String(error?.message ?? error));
  console.log("FAIL", error?.message ?? error);
  await shot("error").catch(() => {});
} finally {
  await app.close();
  if (!process.argv.slice(2).some((a) => !a.startsWith("--")))
    rmSync(base, { recursive: true, force: true });
}
console.log(
  failures.length ? `${failures.length} failed` : "all passed",
  `· screenshots: ${shots}`,
);
process.exit(failures.length ? 1 : 0);
