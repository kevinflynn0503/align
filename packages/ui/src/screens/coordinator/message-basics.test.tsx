import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { Workbench } from "../../index.js";

let host: MockHost;
beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

async function openConversation() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(
    within(screen.getByRole("complementary")).getByRole("button", { name: "总负责" }),
  );
  return await screen.findByPlaceholderText(/描述一个目标/);
}

it("keeps the sent message on screen as the same element when the recorded turn replaces the echo", async () => {
  const box = await openConversation();
  const before = (await host.runs()).length;
  fireEvent.change(box, { target: { value: "整理下一步任务" } });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  const bubble = await screen.findByText("整理下一步任务");
  await waitFor(async () => expect(await host.runs()).toHaveLength(before + 1));
  // the recorded event carries its run; by then the echo has been swapped for it
  await waitFor(() => expect(bubble.closest("[data-run]")).not.toBeNull());
  expect(screen.getAllByText("整理下一步任务")).toEqual([bubble]);
  expect(bubble.isConnected).toBe(true);
});

it("copies a message you sent to the clipboard and says so", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  const box = await openConversation();
  fireEvent.change(box, { target: { value: "把登录改成扫码" } });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await screen.findByText("把登录改成扫码");
  fireEvent.click(screen.getAllByRole("button", { name: "复制" }).at(-1)!);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("把登录改成扫码"));
  expect(await screen.findByRole("button", { name: "已复制" })).toBeTruthy();
});
