// Real-window journey for pasted images: the thumbnail renders, the sent message shows the image,
// and the agent actually receives it (a real CLI names the colour of a solid red picture).
// Runs the built desktop app on its own temporary state directory.
//
//   node apps/desktop/e2e/attachments.e2e.mjs [screenshot-dir]
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { _electron as electron } from "playwright";

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = realpathSync(mkdtempSync(join(tmpdir(), "align-e2e-attach-")));
const shots = process.argv[2] ?? join(base, "shots");
mkdirSync(shots, { recursive: true });

const repo = join(base, "alpha");
mkdirSync(repo);
execFileSync("git", ["init", "-q"], { cwd: repo });
writeFileSync(join(repo, "README.md"), "# alpha\n");
execFileSync("git", ["add", "."], { cwd: repo });
execFileSync(
  "git",
  ["-c", "user.name=e2e", "-c", "user.email=e2e@invalid", "commit", "-qm", "init"],
  {
    cwd: repo,
  },
);

const noProxy = Object.fromEntries(
  ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY", "all_proxy"].map((k) => [
    k,
    "",
  ]),
);
const app = await electron.launch({
  cwd: desktop,
  // The journeys find controls by their Chinese names; with no saved language the UI follows
  // the system, so pin Chromium's locale instead of depending on the machine.
  args: [
    join(desktop, "out/main/index.js"),
    `--user-data-dir=${join(base, "userdata")}`,
    "--lang=zh-CN",
  ],
  env: { ...process.env, ...noProxy, ALIGN_STATE_DIR: join(base, "state"), ALIGN_BACKGROUND: "1" },
});

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};
const win = await app.firstWindow();
let step = 0;
const shot = (name) =>
  win.screenshot({ path: join(shots, `${String(++step).padStart(2, "0")}-${name}.png`) });
/** Whether every <img> matching the selector actually decoded (a blocked or broken image has no width). */
const loaded = (selector) =>
  win.evaluate((sel) => {
    const imgs = [...document.querySelectorAll(sel)];
    return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
  }, selector);

try {
  await win.getByRole("button", { name: "用这个" }).waitFor({ timeout: 90_000 });
  await win.getByRole("button", { name: "用这个" }).click();
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] });
  }, repo);
  await win.getByText("打开本地仓库").first().click();
  await win.getByRole("button", { name: "退出引导" }).click();
  await win.waitForTimeout(1500);
  // The coordinator conversation.
  await win
    .getByRole("complementary", { name: "项目导航" })
    .getByRole("button", { name: "Ada", exact: true })
    .first()
    .click();
  const input = win.getByPlaceholder(/说点什么|描述一个目标/).last();
  await input.waitFor({ timeout: 15_000 });
  await input.click();

  // Paste a solid red picture, the way the clipboard hands one over.
  await input.evaluate(async (el) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 64, 64);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const data = new DataTransfer();
    data.items.add(new File([blob], "red.png", { type: "image/png" }));
    el.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await win.waitForTimeout(1200);
  const thumb = 'img[alt="red.png"], [aria-label*="red.png"] img';
  check(await loaded(thumb), "pasted image: the thumbnail in the composer renders");
  await shot("composer-thumbnail");

  await input.fill("这张图片是什么颜色？只用一个汉字回答。");
  await win.getByRole("button", { name: "发送" }).last().click();
  // The person's message carries the picture.
  await win.waitForTimeout(3000);
  check(
    await loaded('[role="group"][aria-label="red.png"] img'),
    "sent message: the image shows in the conversation",
  );
  await shot("sent-message");

  // The agent saw it: its final answer message (not a proposal card, not tool output) names the colour.
  const question = "这张图片是什么颜色";
  const finalAnswer = () =>
    win.evaluate((q) => {
      const blocks = [...document.querySelectorAll("main .group\\/msg")].filter(
        (el) => !el.textContent.includes(q) && el.textContent.trim(),
      );
      return blocks.at(-1)?.innerText ?? "";
    }, question);
  const deadline = Date.now() + 240_000;
  let answer = "";
  while (Date.now() < deadline) {
    answer = await finalAnswer();
    if (/红/.test(answer)) break;
    await win.waitForTimeout(3000);
  }
  check(
    /红/.test(answer),
    `agent received the image and named its colour (${answer.replace(/\s+/g, " ").slice(0, 80)})`,
  );
  const main = await win.evaluate(() => document.querySelector("main")?.innerText ?? "");
  check(
    !/拆解方案/.test(main),
    "a plain question is answered in conversation, not with a proposal card",
  );
  check(!/@\.work\/assets/.test(main), "no repository path text in the conversation");
  check(
    (main.match(new RegExp(question, "g")) ?? []).length === 1,
    "one user message for one send",
  );
  await shot("agent-answer");
} catch (error) {
  failures.push(String(error?.message ?? error));
  console.log("FAIL", error?.message ?? error);
  await shot("error").catch(() => {});
} finally {
  await app.close();
  if (!process.argv[2]) rmSync(base, { recursive: true, force: true });
}
console.log(
  failures.length ? `${failures.length} failed` : "all passed",
  `· screenshots: ${shots}`,
);
process.exit(failures.length ? 1 : 0);
