import type { Host } from "@align/contracts";
import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StoreProvider, useStore } from "../../store.js";
import { CodeScreen } from "./index.js";

let host: MockHost;
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});
function Destination() {
  const store = useStore();
  return (
    <>
      <button
        type="button"
        onClick={() => store.navigate({ nav: "code", file: "agent/window-bounds" })}
      >
        Locate task branch
      </button>
      <output aria-label="Opened task">{store.panel.kind === "task" ? store.panel.id : ""}</output>
      <CodeScreen />
    </>
  );
}
function boot(source: Host = host) {
  localStorage.clear();
  // Give Floating UI the viewport geometry that happy-dom does not lay out.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 1000, 760),
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(760);
  return render(
    <MantineProvider>
      <StoreProvider host={source}>
        <Destination />
      </StoreProvider>
    </MantineProvider>,
  );
}

async function chooseBranch(name: string) {
  fireEvent.click(screen.getByRole("button", { name: /^分支：/ }));
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(`^${name}(?: 当前)?$`) }));
}

it("follows a branch to its commit, changes files in DiffView and opens its related task", async () => {
  host = new MockHost({ tickMs: 0 });
  const branches = await host.gitBranches();
  const target = branches.find((branch) => branch.name === "agent/window-bounds")!;
  const original = host.gitCommitChanges.bind(host);
  vi.spyOn(host, "gitCommitChanges").mockImplementation(async (hash) => [
    ...(await original(hash)),
    ...(hash === target.hash
      ? [
          {
            path: "notes.md",
            status: "added" as const,
            additions: 1,
            deletions: 0,
            binary: false,
            patch: "@@ -0,0 +1 @@\n+Saved window dimensions\n",
          },
        ]
      : []),
  ]);
  boot();
  await screen.findByRole("list", { name: "提交历史" });
  await chooseBranch("origin/main");
  await screen.findByText("# Workspace");
  fireEvent.click(screen.getByRole("button", { name: "Locate task branch" }));
  const files = within(await screen.findByRole("list", { name: "改动文件" }));
  await waitFor(() => expect(files.getAllByRole("button")).toHaveLength(2));
  fireEvent.click(files.getByRole("button", { name: /notes.md/ }));
  await screen.findByText("Saved window dimensions");
  expect(screen.queryByText("export const restoreWindowBounds = true;")).toBeNull();
  const task = (await host.tasks()).find((item) => item.id === "t-window-bounds")!;
  fireEvent.click(screen.getByRole("button", { name: `关联任务：${task.title}` }));
  expect(screen.getByLabelText("Opened task").textContent).toBe(task.id);
  const root = (await host.gitCommits()).at(-1)!;
  fireEvent.click(
    screen.getByRole("button", { name: `${root.subject} · ${root.hash.slice(0, 7)}` }),
  );
  await screen.findByText("# Workspace");
  expect(screen.queryByText("Saved window dimensions")).toBeNull();
  expect(screen.getByRole("link", { name: "远端仓库" }).getAttribute("href")).toBe(
    "https://github.com/align/align",
  );
});

it("surfaces a history read failure, retries it and refreshes newly added commits", async () => {
  host = new MockHost({ tickMs: 0 });
  const initial = await host.gitCommits();
  const reads = vi
    .spyOn(host, "gitCommits")
    .mockRejectedValueOnce(new Error("Repository unavailable"))
    .mockResolvedValue(initial);
  boot();
  expect((await screen.findByRole("alert")).textContent).toContain("Repository unavailable");
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  await screen.findByRole("list", { name: "提交历史" });
  reads.mockResolvedValue([
    {
      ...initial[0]!,
      hash: "b".repeat(40),
      subject: "External update",
      parents: [initial[0]!.hash],
    },
    ...initial,
  ]);
  fireEvent.click(screen.getByRole("button", { name: "全部分支" }));
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await screen.findByRole("button", { name: "External update · bbbbbbb" });
  expect(screen.queryByRole("alert")).toBeNull();
});

it("does not invent history when the Host lacks support", async () => {
  host = new MockHost({ tickMs: 0 });
  Object.defineProperties(host, {
    gitBranches: { value: undefined },
    gitCommits: { value: undefined },
    gitCommitChanges: { value: undefined },
  });
  boot();
  await screen.findByText("当前连接不提供 Git 历史。");
  expect(screen.queryByRole("list", { name: "提交历史" })).toBeNull();
  expect(screen.queryByRole("list", { name: "改动文件" })).toBeNull();
});

it("searches grouped branches and changes the actual history set when a branch is selected", async () => {
  host = new MockHost({ tickMs: 0 });
  boot();
  const history = within(await screen.findByRole("list", { name: "提交历史" }));
  expect(history.getAllByRole("button")).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: /^分支：/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "搜索 分支" }), {
    target: { value: "window" },
  });
  expect(screen.getAllByRole("option")).toHaveLength(1);
  fireEvent.click(screen.getByRole("option", { name: "agent/window-bounds" }));
  await waitFor(() =>
    expect(
      within(screen.getByRole("list", { name: "提交历史" })).getAllByRole("button"),
    ).toHaveLength(2),
  );
  const chosen = await host.gitCommits(
    200,
    (await host.gitBranches()).find((ref) => ref.name === "agent/window-bounds")!.hash,
  );
  for (const entry of chosen)
    expect(
      screen.getByRole("button", { name: `${entry.subject} · ${entry.hash.slice(0, 7)}` }),
    ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "全部分支" }));
  await waitFor(() =>
    expect(
      within(screen.getByRole("list", { name: "提交历史" })).getAllByRole("button"),
    ).toHaveLength(4),
  );
});
