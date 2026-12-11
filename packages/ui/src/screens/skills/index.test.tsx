import { MantineProvider } from "@mantine/core";
import { MockHost } from "@align/mock";
import { fireEvent, render, screen, within, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { StoreProvider, useStore } from "../../store.js";
import { SkillsScreen } from "./index.js";

let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
  vi.restoreAllMocks();
});
function Library() {
  const { nav } = useStore();
  return (
    <SkillsScreen
      {...(nav.startsWith("skill:") ? { selectedName: decodeURIComponent(nav.slice(6)) } : {})}
    />
  );
}

test("opens Skill profiles from searchable cards and keeps creation on the same detail route", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  for (const [name, purpose] of [
    ["review", "Inspect interface behavior"],
    ["deploy", "Ship a release"],
    ["legacy", "Older checklist"],
  ])
    await host.addSkill({
      kind: "manual",
      files: [
        {
          op: "put",
          path: "SKILL.md",
          content: `---\nname: ${name}\ndescription: ${purpose}\n---\nRead the changes.\n`,
        },
      ],
    });
  const review = (await host.skillLibrary()).items.find((item) => item.name === "review")!;
  await host.updateAgent("ada", { skills: [`lib:review@${review.lock.revision}`] });
  const read = host.skillLibrary.bind(host);
  vi.spyOn(host, "skillLibrary").mockImplementation(async () => ({
    items: (await read()).items.map((item) =>
      item.name === "legacy"
        ? { ...item, status: "invalid" as const, reason: "Missing SKILL.md" }
        : item,
    ),
  }));
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <Library />
      </StoreProvider>
    </MantineProvider>,
  );
  const card = await screen.findByRole("button", { name: "打开 Skill：review" });
  expect(within(card).getByText("Inspect interface behavior")).toBeTruthy();
  expect(within(card).getByText("Ada")).toBeTruthy();
  expect(
    within(screen.getByRole("button", { name: "打开 Skill：legacy" })).getByText(
      "Missing SKILL.md",
    ),
  ).toBeTruthy();
  const search = screen.getByRole("textbox", { name: "搜索 Skills" });
  fireEvent.change(search, { target: { value: "interface" } });
  expect(screen.queryByRole("button", { name: "打开 Skill：deploy" })).toBeNull();
  const user = userEvent.setup();
  card.focus();
  await user.keyboard("{Enter}");
  await screen.findByRole("button", { name: "编辑文件" });
  expect((await host.skillFile({ name: "review", path: "SKILL.md" })).content).toContain(
    "Inspect interface behavior",
  );
  fireEvent.click(screen.getByRole("button", { name: "返回 Skills" }));
  fireEvent.change(screen.getByRole("textbox", { name: "搜索 Skills" }), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "添加 Skill" }));
  fireEvent.click(screen.getByRole("button", { name: /手工创建/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "Skill 名称" }), {
    target: { value: "triage" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Skill 用途" }), {
    target: { value: "Classify feedback" },
  });
  fireEvent.click(screen.getByRole("button", { name: "创建" }));
  await screen.findByRole("button", { name: "编辑文件" });
  expect((await host.skillFile({ name: "triage", path: "SKILL.md" })).content).toContain(
    "Classify feedback",
  );
  fireEvent.click(screen.getByRole("button", { name: "返回 Skills" }));
  await screen.findByRole("button", { name: "打开 Skill：triage" });
});

test("opens native Skill discovery directly from the library and rescans the selected CLI", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  const installed = (await host.skillLibrary()).items;
  const native = vi.spyOn(host, "runtimeSkills").mockImplementation(async (input) => ({
    inventoryId: "inv",
    runtimeId: input.runtimeId,
    scopeId: "scope",
    capturedAt: new Date().toISOString(),
    status: "ready",
    warnings: [],
    items: [],
  }));
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <Library />
      </StoreProvider>
    </MantineProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "扫描本机" }));
  const dialog = within(await screen.findByRole("dialog", { name: "扫描本机 Skills" }));
  await dialog.findByText("这个 CLI 没有发现可复制的 Skill。");
  const calls = native.mock.calls.length;
  fireEvent.click(dialog.getByRole("button", { name: "重新扫描" }));
  await dialog.findByText("这个 CLI 没有发现可复制的 Skill。");
  expect(native.mock.calls.length).toBeGreaterThan(calls);
  expect((await host.skillLibrary()).items).toEqual(installed);
});
