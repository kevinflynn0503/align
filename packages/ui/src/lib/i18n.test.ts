import { expect, it, vi } from "vitest";

async function launch(system: string, stored?: string) {
  localStorage.clear();
  if (stored) localStorage.setItem("align.lang", stored);
  Object.defineProperty(navigator, "languages", { value: [system], configurable: true });
  vi.resetModules();
  const lang = (await import("./i18n.js")).currentLang();
  return [lang, document.documentElement.lang, localStorage.getItem("align.lang")];
}

it("follows the system language until the person chooses one", async () => {
  expect(await launch("en-US")).toEqual(["en", "en", null]);
  expect(await launch("zh-CN")).toEqual(["zh", "zh-Hans", null]);
  expect((await launch("en-US", "zh"))[0]).toBe("zh");
});
