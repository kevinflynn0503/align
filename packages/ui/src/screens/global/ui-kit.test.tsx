import { MockHost } from "@align/mock";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { Workbench } from "../../index.js";

let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
});

it("lists the registered components and opens one", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  host.state.files.set("src/button.tsx", "export const Button = () => null;");
  host.contextResources = async () => [
    {
      id: "button",
      title: "Button",
      path: "src/button.tsx",
      kind: "component",
      ownerId: null,
      state: "reference",
    },
  ];
  render(<Workbench host={host} />);
  const sidebar = within(await screen.findByRole("complementary", { name: "项目导航" }));
  fireEvent.click(await sidebar.findByRole("button", { name: "UI 组件库" }));
  expect(await screen.findByRole("heading", { name: "UI 组件库" })).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: /Button/ }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "UI 组件库" })).toBeNull());
});
