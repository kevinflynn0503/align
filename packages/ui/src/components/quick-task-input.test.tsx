import { MantineProvider } from "@mantine/core";
import { MockHost } from "@align/mock";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { StoreProvider } from "../store.js";
import { QuickTaskInput } from "./quick-task-input.js";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";

let host: MockHost;
beforeEach(() => {
  // Floating UI hides a dropdown that happy-dom reports as clipped; give it a viewport
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  host?.dispose();
  vi.restoreAllMocks();
});

function mount() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <QuickTaskInput node="auth" placeholder="添加任务" />
      </StoreProvider>
    </MantineProvider>,
  );
  return screen.findByRole("textbox", { name: "添加任务" });
}

test("a pasted image rides along into the new task's body", async () => {
  const box = await mount();
  const file = new File([Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0))], "shot.png", {
    type: "image/png",
  });
  fireEvent.paste(box, {
    clipboardData: {
      items: [{ kind: "file", type: "image/png", getAsFile: () => file }],
      files: [file],
      getData: () => "",
    },
  });
  await screen.findByRole("button", { name: "移除图片" });
  await userEvent.setup().type(box, "按钮错位{Enter}");
  await waitFor(async () => {
    const task = (await host.tasks()).find((t) => t.title === "按钮错位");
    expect(task?.goal).toMatch(/!\[\]\(\.work\/assets\/[a-f0-9]+\.png\)/);
  });
});

test("@ in the row offers registered documents and feedback items", async () => {
  const box = await mount();
  const doc = (await host.contextResources()).find(
    (r) => r.kind !== "feedback" && r.ownerId === "auth",
  )!;
  const user = userEvent.setup();
  await user.type(box, "@");
  const list = within(await screen.findByRole("listbox"));
  const named = new RegExp(`^${doc.title}\\s*文档$`);
  expect(await list.findAllByRole("option", { name: named })).not.toHaveLength(0);
  expect(await list.findByRole("option", { name: /反馈工具栏透出滚动卡片/ })).toBeTruthy();
});
