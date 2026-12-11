import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StoreProvider, useStore } from "../../store.js";

import { WorkRow } from "./work-row.js";

/*
 * The row a task or node is listed as: clicking it opens the work; the state
 * dot and the owner face inside it are pickers that write straight back,
 * without opening anything.
 */

let host: MockHost;
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

function Harness({ taskId, nodeId }: { taskId?: string; nodeId?: string }) {
  const s = useStore();
  const task = taskId ? s.helpers.taskById(taskId) : undefined;
  const node = nodeId ? s.helpers.nodeById(nodeId) : undefined;
  return (
    <>
      {task && <WorkRow task={task} />}
      {node && <WorkRow node={node} tree fold={{ count: 2, expanded: true, onToggle: () => {} }} />}
      <output aria-label="opened">{"id" in s.panel ? s.panel.id : ""}</output>
    </>
  );
}

function boot(props: { taskId?: string; nodeId?: string }) {
  localStorage.clear();
  // Floating UI hides a dropdown that happy-dom reports as clipped; give it a viewport
  const bounds = new DOMRect(0, 0, 800, 600);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(bounds);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  host = new MockHost({ tickMs: 0, seeded: true });
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <Harness {...props} />
      </StoreProvider>
    </MantineProvider>,
  );
}

it("changes a task's state and owner from the row, and only the row itself opens it", async () => {
  boot({ taskId: "t-captcha-sms" });
  const row = await screen.findByRole("button", { name: "加短信验证码" });
  const before = (await host.tasks()).find((t) => t.id === "t-captcha-sms")!;

  fireEvent.click(within(row).getByRole("button", { name: /^状态：/ }));
  fireEvent.click(await screen.findByRole("option", { name: "已完成" }));
  await waitFor(async () =>
    expect((await host.tasks()).find((t) => t.id === "t-captcha-sms")?.workState).toBe("done"),
  );
  expect(before.workState).not.toBe("done");

  fireEvent.click(within(row).getByRole("button", { name: /^负责人：/ }));
  fireEvent.click(await screen.findByRole("option", { name: /^Ada/ }));
  await waitFor(async () =>
    expect((await host.tasks()).find((t) => t.id === "t-captcha-sms")?.assignee).toEqual({
      kind: "agent",
      id: "ada",
    }),
  );
  // neither picker opened the detail
  expect(screen.getByLabelText("opened").textContent).toBe("");

  fireEvent.click(row);
  await waitFor(() => expect(screen.getByLabelText("opened").textContent).toBe("t-captcha-sms"));
});

it("opens a node with Enter and writes its state back without touching anything else", async () => {
  boot({ nodeId: "captcha" });
  const row = await screen.findByRole("button", { name: "验证码" });
  const before = (await host.areas()).find((a) => a.id === "captcha")!;

  fireEvent.click(within(row).getByRole("button", { name: /^状态：/ }));
  fireEvent.click(await screen.findByRole("option", { name: "暂停" }));
  await waitFor(async () =>
    expect((await host.areas()).find((a) => a.id === "captcha")).toMatchObject({
      workState: "paused",
      parentId: before.parentId,
      owner: before.owner,
      title: before.title,
      summary: before.summary,
    }),
  );
  expect(within(row).getByRole("button", { name: "收起 验证码 的子项" })).toBeTruthy();
  expect(screen.getByLabelText("opened").textContent).toBe("");

  fireEvent.keyDown(row, { key: "Enter" });
  await waitFor(() => expect(screen.getByLabelText("opened").textContent).toBe("captcha"));
});
