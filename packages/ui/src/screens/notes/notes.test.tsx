import { MantineProvider } from "@mantine/core";
import { MockHost } from "@align/mock";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Fragment, StrictMode } from "react";
import { beforeAll, expect, it, vi } from "vitest";

import { StoreProvider } from "../../store.js";
import { theme } from "../../theme.js";
import { stubCanvasDrawing } from "../canvas/free/test-support.js";
import { NotesScreen } from "./index.js";

beforeAll(stubCanvasDrawing);

const mount = (host: MockHost, strict = false) => {
  const Wrapper = strict ? StrictMode : Fragment;
  return render(
    <Wrapper>
      <MantineProvider theme={theme}>
        <StoreProvider host={host}>
          <NotesScreen />
        </StoreProvider>
      </MantineProvider>
    </Wrapper>,
  );
};
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1cAAAAASUVORK5CYII=";

it("creates an immediately editable note, pastes an image, and reopens the saved Markdown", async () => {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const user = userEvent.setup();
  let view = mount(host);
  try {
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "新建" }).hasAttribute("disabled")).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /文档/ }));
    const editor = await screen.findByRole("textbox", { name: "笔记正文" });
    expect(document.activeElement).toBe(editor);
    await user.keyboard("First idea");
    const data = new DataTransfer();
    data.items.add(
      new File([Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0))], "screen.png", {
        type: "image/png",
      }),
    );
    // happy-dom supplies an Array here; browsers supply the FileList.item method Crepe uses.
    const files = data.files;
    Object.defineProperty(files, "item", { value: (index: number) => files[index] ?? null });
    fireEvent.paste(editor, {
      clipboardData: { files, getData: (type: string) => data.getData(type) },
    });
    const note = (await host.listProjectNotes(root))[0]!;
    await waitFor(async () =>
      expect(await host.readProjectContent(note.path, root)).toContain("../assets/"),
    );
    expect((await host.listProjectNotes(root))[0]?.title).toBe("First idea");
    const saved = await host.readProjectContent(note.path, root);
    view.unmount();
    view = mount(host);
    expect((await screen.findByRole("textbox", { name: "笔记正文" })).textContent).toContain(
      "First idea",
    );
    expect(await host.readProjectContent(note.path, root)).toBe(saved);
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("img")
          .some((img) => img.getAttribute("src")?.startsWith("data:image/png")),
      ).toBe(true),
    );
  } finally {
    view.unmount();
    host.dispose();
  }
});

it("imports a web material through the Notes entry and exposes its fixed note identity", async () => {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const user = userEvent.setup();
  const importedByHost = vi.spyOn(host, "importProjectMaterial");
  const beforeNotes = await host.listProjectNotes(root);
  let view = mount(host, true);
  try {
    expect(screen.queryByRole("textbox", { name: "网页地址" })).toBeNull();
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "导入网页" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    await user.click(screen.getByRole("button", { name: "导入网页" }));
    const address = await screen.findByRole("textbox", { name: "网页地址" });
    fireEvent.change(address, { target: { value: "https://example.com/guide" } });
    fireEvent.click(screen.getByRole("button", { name: /^导入$/ }));

    await waitFor(() => expect(importedByHost).toHaveBeenCalled());
    await waitFor(async () =>
      expect(await host.listProjectNotes(root)).toHaveLength(beforeNotes.length + 1),
    );
    await screen.findByText("来源：https://example.com/guide");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const editor = await screen.findByRole("textbox", { name: "笔记正文" });
    expect(editor.textContent).toContain("example.com");
    await screen.findByRole("button", { name: "导入网页" });
    const note = (await host.listProjectNotes(root))[0]!;
    expect(editor.textContent).not.toContain(note.material!.sourceHash);
    expect(note.material).toMatchObject({ kind: "web", finalUrl: "https://example.com/guide" });
    const current = await host.readContentVersion({ kind: "note", id: note.id }, root);
    expect(await host.listContentVersions(current.ref, root)).toHaveLength(1);
    await user.click(editor);
    await user.keyboard(" local edit");
    view.unmount();
    await waitFor(async () =>
      expect(await host.readProjectContent(note.path, root)).toContain("local edit"),
    );
    expect((await host.listProjectNotes(root))[0]?.material?.sourceHash).toBe(
      note.material?.sourceHash,
    );
    expect(await host.listContentVersions(current.ref, root)).toHaveLength(1);
    view = mount(host, true);
    await screen.findByText("来源：https://example.com/guide");
    expect((await screen.findByRole("textbox", { name: "笔记正文" })).textContent).toContain(
      "local edit",
    );
  } finally {
    view.unmount();
    host.dispose();
  }
});

it("imports a browser-selected PDF when no native desktop picker is available", async () => {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const importedByHost = vi.spyOn(host, "importProjectMaterial");
  const beforeNotes = await host.listProjectNotes(root);
  const view = mount(host);
  try {
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "导入 PDF" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    const importPdf = screen.getByRole("button", { name: "导入 PDF" });
    fireEvent.click(importPdf);
    const file = new File(["%PDF-1.4 mock"], "browser.pdf", { type: "application/pdf" });
    Object.defineProperty(file, "arrayBuffer", {
      value: async () => new TextEncoder().encode("%PDF-1.4 mock").buffer,
    });
    fireEvent.change(screen.getByLabelText("选择本地 PDF"), { target: { files: [file] } });
    await waitFor(() => expect(importedByHost).toHaveBeenCalled());
    expect(importedByHost.mock.calls[0]?.[1]).toBe(root);
    await expect(importedByHost.mock.results[0]!.value).resolves.toBeTruthy();
    await waitFor(async () =>
      expect(await host.listProjectNotes(root)).toHaveLength(beforeNotes.length + 1),
    );
    await screen.findByText("来源：browser.pdf");
    const note = (await host.listProjectNotes(root))[0]!;
    expect(note.material).toMatchObject({ kind: "pdf", source: "browser.pdf", pageCount: 1 });
    expect((await host.readContentVersion({ kind: "note", id: note.id }, root)).body).toContain(
      "## 第 1 页",
    );
  } finally {
    view.unmount();
    host.dispose();
  }
});

it("preserves an immediate local edit through a competing update and navigation until resolved", async () => {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const path = ".work/notes/shared.md";
  const initial = "Original\n";
  await host.writeProjectContent(path, initial, root, null);
  const user = userEvent.setup();
  let view = mount(host);
  try {
    const editor = await screen.findByRole("textbox", { name: "笔记正文" });
    await user.click(editor);
    await user.keyboard("{Control>}a{/Control}Human draft");
    await act(async () => {
      await host.writeProjectContent(path, "Agent edit\n", root, initial);
    });
    await screen.findByRole("button", { name: "保存本地版本" });
    expect(editor.textContent).toContain("Human draft");
    view.unmount();
    view = mount(host);
    expect((await screen.findByRole("textbox", { name: "笔记正文" })).textContent).toContain(
      "Human draft",
    );
    expect(await host.readProjectContent(path, root)).toBe("Agent edit\n");
    await user.click(await screen.findByRole("button", { name: "保存本地版本" }));
    await waitFor(async () =>
      expect(await host.readProjectContent(path, root)).toContain("Human draft"),
    );
  } finally {
    view.unmount();
    host.dispose();
  }
});

it("flushes a fast edit on navigation and keeps notes isolated when switching projects", async () => {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  const alpha = (await host.project())!.repoRoot;
  const beta = "/Users/me/work/notes-beta";
  const path = ".work/notes/quick.md";
  await host.writeProjectContent(path, "Start\n", alpha, null);
  const user = userEvent.setup();
  let view = mount(host);
  try {
    await user.click(await screen.findByRole("textbox", { name: "笔记正文" }));
    await user.keyboard(" quick");
    view.unmount();
    await waitFor(async () =>
      expect(await host.readProjectContent(path, alpha)).toContain("quick"),
    );
    view = mount(host);
    await act(async () => {
      await host.openProject(beta);
    });
    // the other project has only its own starter note, never alpha's
    await waitFor(async () =>
      expect((await host.listProjectNotes(beta)).map((note) => note.title)).toEqual([
        "欢迎使用笔记",
      ]),
    );
    expect(screen.queryByRole("textbox", { name: "笔记正文" })).toBeNull();
    await expect(host.writeProjectContent(path, "wrong", alpha, null)).rejects.toThrow();
    await act(async () => {
      await host.openProject(alpha);
    });
    expect((await screen.findByRole("textbox", { name: "笔记正文" })).textContent).toContain(
      "quick",
    );
  } finally {
    view.unmount();
    host.dispose();
  }
});

it("offers one starter note once, and an empty list has a friendly way to make the first note", async () => {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  const root = "/Users/me/work/fresh-notes";
  await host.openProject(root);
  let view = mount(host);
  try {
    expect((await host.listProjectNotes(root)).map((note) => note.title)).toEqual(["欢迎使用笔记"]);
    await screen.findByRole("textbox", { name: "笔记正文" });
    const [starter] = await host.listProjectNotes(root);
    await host.deleteProjectNote(starter!.id, root);
    expect(await host.listProjectNotes(root)).toEqual([]);
    view.unmount();
    view = mount(host);
    const empty = (await screen.findByText("还没有笔记")).parentElement!;
    await waitFor(() =>
      expect(within(empty).getByRole("button", { name: "新建" }).hasAttribute("disabled")).toBe(
        false,
      ),
    );
    fireEvent.click(within(empty).getByRole("button", { name: "新建" }));
    const kinds = (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
    expect(kinds).toEqual([expect.stringContaining("文档"), "画布"]);
  } finally {
    view.unmount();
    host.dispose();
  }
});

it("makes a hand-drawn canvas from the New menu, lists it with the notes, and opens it full screen with a way back", async () => {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const view = mount(host);
  try {
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "新建" }).hasAttribute("disabled")).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /画布/ }));
    const canvas = (await host.listProjectNotes(root)).find((note) => note.kind === "canvas");
    expect(canvas?.title).toBe("未命名画布");
    expect(await host.readFile(canvas!.path, root)).toContain('"type":"excalidraw"');
    // the canvas is a screen of its own: a title row naming it, and the way back to the list
    const back = await screen.findByRole("button", { name: "返回笔记列表" });
    expect(screen.getByRole("heading", { name: "未命名画布" })).toBeTruthy();
    fireEvent.click(back);
    expect(await screen.findByRole("navigation", { name: "笔记列表" })).toBeTruthy();
    // opened again from the list, Escape on an idle canvas leaves it too
    fireEvent.click(
      screen
        .getAllByRole("button", { name: /^未命名画布/ })
        .find((b) => !/的选项$/.test(b.ariaLabel ?? b.textContent ?? ""))!,
    );
    const drawing = await screen.findByRole(
      "region",
      { name: "原型", busy: false },
      { timeout: 10_000 },
    );
    fireEvent.keyDown(within(drawing).getByRole("radio", { name: "矩形" }), { key: "Escape" });
    expect(await screen.findByRole("navigation", { name: "笔记列表" })).toBeTruthy();
  } finally {
    view.unmount();
    host.dispose();
  }
});
