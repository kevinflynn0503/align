import { MockHost } from "@align/mock";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { Workbench } from "../../index.js";

let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
});

async function openMemories() {
  const sidebar = within(await screen.findByRole("complementary", { name: "项目导航" }));
  fireEvent.click(await sidebar.findByRole("button", { name: /^记忆/ }));
}

it("leaves one example memory with an explanation on the first visit, and not again once deleted", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  host.state.globalMemories.clear();
  render(<Workbench host={host} />);
  await openMemories();

  expect(await screen.findByRole("article", { name: /示例/ })).toBeTruthy();
  expect(screen.getByRole("region", { name: "什么是记忆" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: /^删除 示例/ }));
  fireEvent.click(await screen.findByRole("button", { name: "删除" }));
  await waitFor(() => expect(screen.queryByRole("article", { name: /示例/ })).toBeNull());
  expect(screen.getAllByRole("button", { name: "新建记忆" }).length).toBeGreaterThan(0);

  cleanup();
  render(<Workbench host={host} />);
  await openMemories();
  await screen.findAllByRole("button", { name: "新建记忆" });
  expect(screen.queryByRole("article", { name: /示例/ })).toBeNull();
  expect(screen.queryByRole("region", { name: "什么是记忆" })).toBeNull();
});
