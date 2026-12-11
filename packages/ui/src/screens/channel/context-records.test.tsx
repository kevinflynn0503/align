import { MantineProvider } from "@mantine/core";
import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { ReactNode } from "react";

import { StoreProvider, useStore } from "../../store.js";
import { theme } from "../../theme.js";
import { ContextSplitView } from "./context-split-view.js";

// The previewer is not what these journeys are about.
vi.mock("../files/index.js", () => ({
  FileScreen: ({ filePath }: { filePath: string }) => <div data-testid="preview">{filePath}</div>,
}));

async function mount(extra?: ReactNode) {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  const project = (await host.project())!;
  const view = render(
    <MantineProvider theme={theme}>
      <StoreProvider host={host}>
        <ContextSplitView channels={[]} projectId={project.id} projectName={project.name} />
        {extra}
      </StoreProvider>
    </MantineProvider>,
  );
  return { host, view, user: userEvent.setup() };
}
const openMenu = async (name: string, item: string) => {
  fireEvent.click(await screen.findByRole("button", { name: `${name} 的选项` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};
const confirm = async (label: string) =>
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: label }));

function Probe() {
  const s = useStore();
  return <output aria-label="状态">{`${s.nav}|${s.chatDraft}`}</output>;
}

it("has no sketch button; New offers registering a file or tidying by conversation", async () => {
  const { host, view } = await mount(<Probe />);
  try {
    expect(screen.queryByRole("button", { name: /新建草图/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "新建草图画布" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "新建" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining("登记文件"),
      "通过对话整理",
    ]);
    fireEvent.click(items[1]!);
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "状态" }).textContent).toBe(
        "chat|整理一下项目上下文：",
      ),
    );
  } finally {
    view.unmount();
    host.dispose();
  }
});

it("registers a repository file that is not in the directory yet", async () => {
  const { host, view, user } = await mount();
  try {
    const root = (await host.project())!.repoRoot;
    const registered = new Set((await host.contextResources()).map((r) => r.path));
    const candidate = (await host.repoFilePaths!(root)).find((path) => !registered.has(path))!;
    fireEvent.click(await screen.findByRole("button", { name: "新建" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /登记文件/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "搜索仓库文件" }), candidate);
    fireEvent.click(await within(dialog).findByRole("listitem"));
    await waitFor(async () =>
      expect((await host.contextResources()).some((r) => r.path === candidate)).toBe(true),
    );
    expect(await screen.findByRole("button", { name: candidate.split("/").pop()! })).toBeTruthy();
  } finally {
    view.unmount();
    host.dispose();
  }
});

it("renames a registered canvas and closes it when it is deleted", async () => {
  const { host, view, user } = await mount();
  try {
    const canvas = await host.createCanvas!({ title: "我的草图" });
    fireEvent.click(await screen.findByRole("button", { name: "我的草图" }));
    await waitFor(() => expect(screen.getByTestId("preview").textContent).toBe(canvas.path));

    await openMenu("我的草图", "重命名");
    const rename = await screen.findByRole("textbox", { name: "重命名 我的草图" });
    await user.clear(rename);
    await user.type(rename, "新草图{Enter}");
    expect(await screen.findByRole("button", { name: "新草图" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "我的草图" })).toBeNull();

    await openMenu("新草图", "删除");
    await confirm("删除");
    await waitFor(() => expect(screen.queryByRole("button", { name: "新草图" })).toBeNull());
    expect((await host.contextResources()).some((r) => r.path === canvas.path)).toBe(false);
    expect(screen.queryByText(canvas.path)).toBeNull();
  } finally {
    view.unmount();
    host.dispose();
  }
});

it("unregisters a context file and says the file stays", async () => {
  const { host, view } = await mount();
  try {
    await screen.findAllByRole("button", { name: /的选项$/ });
    const row = document.querySelector<HTMLButtonElement>("button[data-file]")!;
    const path = row.dataset["file"]!;
    const title = row.getAttribute("aria-label")!;
    await openMenu(title, "取消登记");
    expect(within(await screen.findByRole("dialog")).getByText(/文件仍保留/)).toBeTruthy();
    await confirm("取消登记");
    await waitFor(() =>
      expect(document.querySelector(`button[data-file="${CSS.escape(path)}"]`)).toBeNull(),
    );
    expect((await host.contextResources()).some((r) => r.path === path)).toBe(false);
    await expect(host.readFile(path)).resolves.toEqual(expect.any(String));
  } finally {
    view.unmount();
    host.dispose();
  }
});
