import { setLang } from "../../lib/i18n.js";
import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { StoreProvider, useStore } from "../../store.js";
import { WorkDetail } from "./index.js";

let host: MockHost;
afterEach(() => {
  setLang("zh");
  host?.dispose();
  vi.restoreAllMocks();
});
function fixture() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  host.state.project = {
    ...host.state.project!,
    repoRoot: `/work-detail-${crypto.randomUUID()}`,
    dataMode: "workflow",
  };
  host.state.agents.clear();
  host.state.tasks.clear();
  host.state.runs.clear();
  host.state.areas.set("auth", {
    ...host.state.areas.get("auth")!,
    docs: [],
    owner: null,
    summary: "Original scope",
    workType: "feature",
    workState: "draft",
    ownerLabel: "Taylor",
  });
  host.contextResources = async () => [];
}
function Probe() {
  const s = useStore();
  return <output aria-label="opened file">{s.file}</output>;
}
function mount() {
  return render(
    <MantineProvider>
      <StoreProvider host={host}>
        <WorkDetail kind="node" id="auth" />
        <Probe />
      </StoreProvider>
    </MantineProvider>,
  );
}

it("reads and edits the canonical body file, preserves front matter and keeps other references as links", async () => {
  fixture();
  const path = ".work/modules/auth.md";
  const reference = ".work/research/accepted.md";
  host.state.files.set(
    path,
    "---\nowner: auth\n---\n\n# Account behavior\n\nKeep the signed-in session.\n",
  );
  host.state.areas.set("auth", { ...host.state.areas.get("auth")!, docs: [reference] });
  host.contextResources = async () => [
    { id: "own", title: "账户设计", path, ownerId: "auth", kind: "document", state: "draft" },
    {
      id: "reference",
      title: "已采用的调研",
      path: reference,
      ownerId: "auth",
      kind: "document",
      state: "reference",
    },
  ];
  mount();
  const editor = await screen.findByRole("textbox", { name: /auth\.md/ });
  const user = userEvent.setup();
  await user.click(editor);
  await user.keyboard("Reconciled ");
  fireEvent.keyDown(editor, { key: "s", metaKey: true });
  await waitFor(async () => expect(await host.readFile(path)).toContain("Reconciled"));
  expect(await host.readFile(path)).toContain("owner: auth");
  expect(host.state.areas.get("auth")?.summary).toBe("Original scope");
  fireEvent.click(screen.getByRole("button", { name: "已采用的调研" }));
  expect(screen.getByLabelText("opened file").textContent).toBe(reference);
});

it("autosaves inline text without reverting new properties and keeps a competing edit until resolved", async () => {
  fixture();
  mount();
  const editor = await screen.findByRole("textbox", { name: /正文/ });
  const user = userEvent.setup();
  await user.click(editor);
  await user.keyboard("Local revision ");
  host.state.areas.set("auth", {
    ...host.state.areas.get("auth")!,
    title: "Updated title",
    ownerLabel: "Morgan",
    paths: ["packages/auth"],
  });
  host.bus.emit("areas");
  await screen.findByRole("heading", { name: "Updated title" });
  await waitFor(() => expect(host.state.areas.get("auth")?.summary).toContain("Local revision"), {
    timeout: 3000,
  });
  expect(host.state.areas.get("auth")).toMatchObject({
    title: "Updated title",
    ownerLabel: "Morgan",
    paths: ["packages/auth"],
  });
  await user.click(editor);
  await user.keyboard("Next draft ");
  host.state.areas.set("auth", { ...host.state.areas.get("auth")!, summary: "External revision" });
  host.bus.emit("areas");
  await screen.findByRole("button", { name: "载入当前正文" });
  expect(editor.textContent).toContain("Next draft");
  expect(host.state.areas.get("auth")?.summary).toBe("External revision");
  fireEvent.click(screen.getByRole("button", { name: "保存本地版本" }));
  await waitFor(() => expect(host.state.areas.get("auth")?.summary).toContain("Next draft"));
});

it("serializes edits during a pending save and keeps a failed draft when the detail reopens", async () => {
  fixture();
  const original = host.saveArea.bind(host);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const saving = vi.spyOn(host, "saveArea").mockImplementationOnce(async (...args) => {
    await gate;
    return original(...args);
  });
  let view = mount();
  const editor = await screen.findByRole("textbox", { name: /正文/ });
  const user = userEvent.setup();
  await user.click(editor);
  await user.keyboard("First ");
  fireEvent.keyDown(editor, { key: "s", metaKey: true });
  await waitFor(() => expect(saving).toHaveBeenCalledTimes(1));
  await user.click(editor);
  await user.keyboard("Second ");
  act(() => setLang("en"));
  expect(screen.getByRole("textbox", { name: "Body" })).toBe(editor);
  expect(editor.textContent).toContain("Second");
  await user.keyboard("{Control>}z{/Control}");
  expect(editor.textContent).not.toContain("Second");
  await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  expect(editor.textContent).toContain("Second");
  act(() => setLang("zh"));
  fireEvent.keyDown(editor, { key: "s", metaKey: true });
  expect(saving).toHaveBeenCalledTimes(1);
  release();
  await waitFor(() => expect(host.state.areas.get("auth")?.summary).toContain("Second"));
  expect(host.state.areas.get("auth")?.summary).toContain("First");
  saving.mockRejectedValueOnce(new Error("Disk unavailable"));
  await user.click(editor);
  await user.keyboard("Retained ");
  fireEvent.keyDown(editor, { key: "s", metaKey: true });
  await screen.findByRole("button", { name: "重试保存" });
  view.unmount();
  view = mount();
  expect((await screen.findByRole("textbox", { name: /正文/ })).textContent).toContain("Retained");
  fireEvent.click(screen.getByRole("button", { name: "重试保存" }));
  await waitFor(() => expect(host.state.areas.get("auth")?.summary).toContain("Retained"));
  view.unmount();
});

it("loads the external body and cancels a queued local save", async () => {
  fixture();
  mount();
  const editor = await screen.findByRole("textbox", { name: /正文/ });
  const user = userEvent.setup();
  await user.click(editor);
  await user.keyboard("Discarded draft ");
  host.state.areas.set("auth", { ...host.state.areas.get("auth")!, summary: "External revision" });
  host.bus.emit("areas");
  fireEvent.click(await screen.findByRole("button", { name: "载入当前正文" }));
  await waitFor(() => expect(editor.textContent).toContain("External revision"));
  await new Promise((resolve) => setTimeout(resolve, 900));
  expect(host.state.areas.get("auth")?.summary).toBe("External revision");
});

it("changes priority and date through property pickers and preserves acceptance and results", async () => {
  fixture();
  host.state.areas.set("auth", {
    ...host.state.areas.get("auth")!,
    acceptance: "Keep the signed-in session",
    result: {
      summary: "Shared content is available",
      checks: [{ name: "Saved content survives reopening", status: "passed" }],
    },
  });
  const table = host.state.tables.get("requirements")!;
  host.state.tables.set(table.id, {
    ...table,
    columns: [...table.columns, { key: "due", label: "截止", type: "date" }],
    rows: [
      {
        id: "auth",
        updatedAt: "2026-09-07T00:00:00Z",
        values: { title: "账户", priority: "高", due: "2026-09-12" },
      },
    ],
  });
  const bounds = new DOMRect(0, 0, 800, 600);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(bounds);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  mount();
  const properties = within(await screen.findByRole("complementary", { name: "属性" }));
  fireEvent.click(properties.getByRole("button", { name: /优先级/ }));
  fireEvent.click(await screen.findByRole("option", { name: "中" }));
  await waitFor(() => expect(host.state.tables.get(table.id)?.rows[0]?.values.priority).toBe("中"));
  fireEvent.click(properties.getByRole("button", { name: /截止/ }));
  fireEvent.click(await screen.findByRole("button", { name: "2026-09-15" }));
  await waitFor(() =>
    expect(host.state.tables.get(table.id)?.rows[0]?.values.due).toBe("2026-09-15"),
  );
  expect(screen.getByRole("textbox", { name: "验收" }).textContent).toContain(
    "Keep the signed-in session",
  );
  expect(screen.getByText("Saved content survives reopening")).toBeTruthy();
});

it("keeps an in-flight body save with its original project when the repository changes", async () => {
  fixture();
  const root = host.state.project!.repoRoot;
  const original = host.saveArea.bind(host);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.spyOn(host, "saveArea").mockImplementationOnce(async (...args) => {
    await gate;
    return original(...args);
  });
  mount();
  const editor = await screen.findByRole("textbox", { name: /正文/ });
  const user = userEvent.setup();
  await user.click(editor);
  await user.keyboard("Project A draft ");
  fireEvent.keyDown(editor, { key: "s", metaKey: true });
  await screen.findByText("保存中…");
  host.state.project = { ...host.state.project!, repoRoot: `${root}/other` };
  host.state.areas.set("auth", { ...host.state.areas.get("auth")!, summary: "Project B body" });
  host.bus.emit("project");
  host.bus.emit("areas");
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: /正文/ }).textContent).toContain("Project B body"),
  );
  release();
  await waitFor(() => expect(screen.queryByText("保存中…")).toBeNull());
  expect(host.state.areas.get("auth")?.summary).toBe("Project B body");
  host.state.project = { ...host.state.project!, repoRoot: root };
  host.state.areas.set("auth", { ...host.state.areas.get("auth")!, summary: "Original scope" });
  host.bus.emit("project");
  host.bus.emit("areas");
  const retry = await screen.findByRole("button", { name: "重试保存" });
  expect(screen.getByRole("textbox", { name: /正文/ }).textContent).toContain("Project A draft");
  fireEvent.click(retry);
  await waitFor(() => expect(host.state.areas.get("auth")?.summary).toContain("Project A draft"));
});

it("pastes an image into a module body and reads the saved relative image link when reopened", async () => {
  fixture();
  const path = ".work/modules/auth.md";
  host.state.files.set(path, "# Account behavior\n");
  host.contextResources = async () => [
    { id: "own", title: "账户设计", path, ownerId: "auth", kind: "document", state: "draft" },
  ];
  let view = mount();
  const editor = await screen.findByRole("textbox", { name: /auth\.md/ });
  const user = userEvent.setup();
  await user.click(editor);
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1cAAAAASUVORK5CYII=";
  const data = new DataTransfer();
  data.items.add(
    new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], "screen.png", {
      type: "image/png",
    }),
  );
  const files = data.files;
  Object.defineProperty(files, "item", { value: (index: number) => files[index] ?? null });
  fireEvent.paste(editor, {
    clipboardData: { files, getData: (type: string) => data.getData(type) },
  });
  await waitFor(async () => expect(await host.readFile(path)).toContain("../assets/"), {
    timeout: 3000,
  });
  view.unmount();
  view = mount();
  await screen.findByRole("textbox", { name: /auth\.md/ });
  await waitFor(() =>
    expect(
      screen
        .getAllByRole("img")
        .some((image) => image.getAttribute("src")?.startsWith("data:image/png")),
    ).toBe(true),
  );
  view.unmount();
});
