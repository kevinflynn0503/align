import { MockHost } from "@align/mock";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Workbench } from "../index.js";

let host: MockHost;
beforeEach(() => {
  // Floating UI hides a dropdown that happy-dom reports as clipped; give it a viewport
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

it("offers matching tasks while @ is typed and puts the pick in the message without sending", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  render(<Workbench host={host} />);
  const sidebar = within(await screen.findByRole("complementary"));
  const user = userEvent.setup();
  await user.click(sidebar.getByRole("button", { name: "总负责" }));
  const box = (await screen.findByPlaceholderText(/描述一个目标/)) as HTMLTextAreaElement;
  const runs = (await host.runs()).length;
  await user.type(box, "看看 @加短信");
  const list = within(await screen.findByRole("listbox", { name: "引用文件或任务" }));
  expect(list.getByRole("option", { name: /加短信验证码/ })).toBeTruthy();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(box.value).toBe("看看 @t-captcha-sms "));
  await waitFor(() => expect(screen.queryByRole("listbox", { name: "引用文件或任务" })).toBeNull());
  await user.type(box, "@zzz-no-match");
  await screen.findByText("没有匹配的文件或任务");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("listbox", { name: "引用文件或任务" })).toBeNull());
  expect((await host.runs()).length).toBe(runs);
});
