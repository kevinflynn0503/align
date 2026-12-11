import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Workbench } from "../../index.js";

/*
 * The conversation as 32 §12.5 draws it: folded tool groups that open to one
 * line per call, reasoning behind a one-line fold, run dividers, the run's
 * change as a card, and references a person can click.
 */

let host: MockHost;
afterEach(() => host?.dispose());

/** Boot on the seeded project and open the reviewed task's conversation. */
async function openSession() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  await screen.findAllByText("加短信验证码");
  fireEvent.click(await screen.findByRole("button", { name: "# 桌面外壳" }));
  fireEvent.click((await screen.findAllByText("侧栏折叠状态持久化"))[0]!);
  fireEvent.click(
    within(await screen.findByRole("complementary", { name: "任务详情" })).getByRole("button", {
      name: "查看运行",
    }),
  );
  const panel = within(await screen.findByRole("complementary", { name: "运行详情" }));
  await panel.findByText(/开始处理「侧栏折叠状态持久化」/);
  return panel;
}

describe("the session timeline", () => {
  it("shows one card per tool call, collapsed, and opens it to the input and the output", async () => {
    const panel = await openSession();
    // the seeded run runs the checks twice; the first typecheck is the one that failed
    expect(panel.getAllByRole("button", { name: "pnpm test" })).toHaveLength(1);
    expect(panel.queryByText(/error TS2322/)).toBeNull();
    // one call failed and says so; the passing ones do not
    expect(panel.getAllByRole("img", { name: "失败" })).toHaveLength(1);
    const open = panel.getAllByRole("button", { name: "运行的详情" })[0]!;
    expect(open.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(open);
    expect(open.getAttribute("aria-expanded")).toBe("true");
    expect(panel.getByText(/error TS2322/)).toBeTruthy();
    expect(panel.getByRole("button", { name: "复制全部" })).toBeTruthy();
  });

  it("opens a read file from its tool card", async () => {
    const panel = await openSession();
    fireEvent.click(panel.getByRole("button", { name: ".work/modules/shell.md" }));
    await screen.findByRole("heading", { name: "桌面外壳" });
  });

  it("shows each file a turn changed, and opens it to the patch", async () => {
    const panel = await openSession();
    const file = panel.getByRole("button", { name: /window-state\.ts \+31/ });
    expect(file.getAttribute("aria-expanded")).toBe("false");
    expect(panel.queryByText(/sidebarCollapsed: boolean;/)).toBeNull();
    fireEvent.click(file);
    expect(panel.getAllByText(/sidebarCollapsed: boolean;/).length).toBeGreaterThan(0);
  });

  it("keeps long reasoning behind a one-line fold", async () => {
    const panel = await openSession();
    const fold = panel.getByRole("button", { name: /思考 · \d+ 字/ });
    expect(panel.queryByText(/首帧由主进程决定/)).toBeNull();
    fireEvent.click(fold);
    expect(panel.getByText(/首帧由主进程决定/)).toBeTruthy();
  });

  it("marks where the run began, with what it ran, and how it ended", async () => {
    const panel = await openSession();
    expect(panel.getByText("执行 #1 开始 · Bob · gpt-5 · high")).toBeTruthy();
    expect(panel.getByText("执行结束 · 待审查")).toBeTruthy();
  });

  it("closes a run a Host restart cut short with 执行中断", async () => {
    await openSession();
    // 改密码流程超时 is parked mid-run, which is what a restart interrupts
    host.interrupt("run-pwd");
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "项目导航" })).getByRole("button", {
        name: "# 登录与账户",
      }),
    );
    fireEvent.click((await screen.findAllByText("改密码流程超时"))[0]!);
    fireEvent.click(
      within(await screen.findByRole("complementary", { name: "任务详情" })).getByRole("button", {
        name: "查看运行",
      }),
    );
    const panel = within(await screen.findByRole("complementary", { name: "运行详情" }));
    // the status bar says it as well; this is the divider that ends the run
    await waitFor(() =>
      expect(
        panel.getAllByText("执行中断").filter((el) => !el.closest('[role="status"]')),
      ).toHaveLength(1),
    );
  });

  it("shows the run's change as a card that opens to the patch", async () => {
    const panel = await openSession();
    const card = panel.getByRole("button", { name: /改动 2 个文件/ });
    expect(panel.queryByText(/sidebarCollapsed: boolean;/)).toBeNull();
    fireEvent.click(card);
    expect(panel.getAllByText(/sidebarCollapsed: boolean;/).length).toBeGreaterThan(0);
  });

  it("opens the task an agent mentions by id", async () => {
    const panel = await openSession();
    fireEvent.click(panel.getByRole("button", { name: "t-window-bounds" }));
    const drawer = within(await screen.findByRole("complementary", { name: "任务详情" }));
    expect((await drawer.findAllByText("记住窗口位置与大小")).length).toBeGreaterThan(0);
  });
});
