import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Workbench } from "../../index.js";

/*
 * A question from the agent offers its options and a free-text answer, and the
 * card outlives the answer; the status bar under the conversation says what
 * the run is waiting for and moves on when it gets it (32 §12.5 `turn`).
 */

let host: MockHost;
afterEach(() => host?.dispose());

const QUESTION = "过期测试的 RESET_LINK_TTL 从哪里读？";

/** Boot on the seeded project and open the parked task's conversation. */
async function openParked() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  await screen.findAllByText("加短信验证码");
  fireEvent.click((await screen.findAllByText("改密码流程超时"))[0]!);
  fireEvent.click(
    within(await screen.findByRole("complementary", { name: "任务详情" })).getByRole("button", {
      name: "查看运行",
    }),
  );
  const panel = within(await screen.findByRole("complementary", { name: "运行详情" }));
  await panel.findAllByText(QUESTION);
  return panel;
}

const pending = async () => (await host.inbox()).filter((i) => i.id === "inbox-pwd-env");

describe("the question card", () => {
  it("answers with an option and keeps the card with the answer", async () => {
    const panel = await openParked();
    expect(panel.getByRole("button", { name: "写进本地 .env" })).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "用代码里的常量" }));
    await waitFor(async () => expect(await pending()).toHaveLength(0));
    await panel.findByText("你的回答：用代码里的常量");
    expect(panel.getAllByText(QUESTION).length).toBeGreaterThan(0);
    expect(panel.queryByRole("button", { name: "写进本地 .env" })).toBeNull();
  });

  it("takes a free-text answer when none of the options fit", async () => {
    const panel = await openParked();
    fireEvent.click(panel.getByRole("button", { name: "都不是，我来说…" }));
    const box = panel.getByPlaceholderText("用自己的话回答，回车发送");
    fireEvent.change(box, { target: { value: "从配置服务读" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(async () => expect(await pending()).toHaveLength(0));
    await panel.findByText("你的回答：从配置服务读");
  });
});

describe("the session status bar", () => {
  it("offers 续跑 on an interrupted run and starts a new one for the same task", async () => {
    const panel = await openParked();
    host.interrupt("run-pwd");
    const bar = panel.getByRole("status");
    await waitFor(() => expect(bar.textContent).toContain("执行中断"));
    fireEvent.click(await within(bar).findByRole("button", { name: "续跑" }));
    await waitFor(async () => {
      const runs = (await host.runs()).filter((r) => r.taskId === "t-pwd-timeout");
      expect(runs.length).toBe(2);
      expect(runs.some((r) => r.outcome === "running")).toBe(true);
    });
  });

  it("says what the run waits for, then follows the run once answered", async () => {
    const panel = await openParked();
    const bar = panel.getByRole("status");
    expect(bar.textContent).toContain(`等你：${QUESTION}`);
    fireEvent.click(panel.getByRole("button", { name: "用代码里的常量" }));
    await waitFor(() => expect(bar.textContent).not.toContain("等你"));
    // the mock agent finishes its script instantly: the run is in review
    await host.settle();
    await waitFor(() => expect(bar.textContent).toContain("待审查"));
  });
});
