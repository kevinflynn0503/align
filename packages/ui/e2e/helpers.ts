import { expect, type Page } from "@playwright/test";

/** Generous wait: the machine may be under load from another vitest session. */
export const visible = { timeout: 15_000 } as const;

/**
 * Fresh MockHost per load. `tick=0` runs scripted agents on microtasks so the
 * suite stays well under 60 s; `empty` is the unseeded first-run Host.
 */
export async function openWorkbench(page: Page, query = "tick=0"): Promise<void> {
  await page.addInitScript(() => {
    localStorage.clear();
  });
  await page.goto(`/?${query}`);
}

export async function openSeeded(page: Page): Promise<void> {
  await openWorkbench(page);
  await expect(page.getByRole("heading", { name: "工作", exact: true })).toBeVisible(visible);
}

export function sidebar(page: Page) {
  return page.getByRole("complementary", { name: "项目导航", exact: true });
}

export function drawer(page: Page, name = "任务详情") {
  return page.getByRole("complementary", { name, exact: true });
}

/** One board column, found by the header word the component tests use. */
export function boardColumn(page: Page, label: string) {
  return page
    .locator("section")
    .filter({ has: page.getByText(label, { exact: true }) })
    .first();
}

/** Select the accessible radio using the same keyboard action as a person. */
export async function chooseSegment(page: Page, name: string): Promise<void> {
  const radio = page.getByRole("radio", { name, exact: true });
  await radio.focus();
  await radio.press("Space");
  await expect(radio).toBeChecked();
}
