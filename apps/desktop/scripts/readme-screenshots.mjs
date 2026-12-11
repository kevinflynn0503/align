// Regenerates the README screenshots from the UI dev server against the mock Host, headless.
//   node apps/desktop/scripts/readme-screenshots.mjs http://localhost:5187 docs/images
import { chromium } from "playwright";
const base = process.argv[2],
  out = process.argv[3];
const browser = await chromium.launch({ channel: "chrome", headless: true });
for (const lang of ["en", "zh"]) {
  for (const theme of [lang === "en" ? "dark" : "light"]) {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: theme,
    });
    const page = await ctx.newPage();
    await page.addInitScript(
      ([l, t]) => {
        localStorage.setItem("align.lang", l);
        localStorage.setItem("align.theme", t);
      },
      [lang, theme],
    );
    await page.goto(lang === "en" ? `${base}/?locale=en` : base);
    await page.waitForTimeout(2500);
    const side = page.getByRole("complementary").first();
    const shot = async (name) => {
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${out}/${name}-${lang}-${theme}.png` });
    };
    await shot("channel");
    await side.getByRole("button", { name: /^Align$/ }).click();
    await shot("project");
    await page
      .getByRole("tab", { name: lang === "en" ? /PRs & branches/ : /PR 与分支/ })
      .first()
      .click()
      .catch(() =>
        page
          .getByText(lang === "en" ? /PRs & branches/ : /PR 与分支/)
          .first()
          .click(),
      );
    await shot("review");
    await side.getByRole("button", { name: /^Align$/ }).click();
    await side
      .getByRole("button", { name: lang === "en" ? /^Lead$|^总负责$/ : /^总负责$/ })
      .first()
      .click()
      .catch(() => {});
    await shot("lead");
    await side.getByRole("button", { name: /^Agents/ }).click();
    await shot("agents");
    await ctx.close();
  }
}
await browser.close();
