import type { Scene } from "../canvas/free/scene.js";
import { stubCanvasDrawing } from "../canvas/free/test-support.js";
import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { Workbench } from "../../index.js";

/* A registered canvas opens as Excalidraw, and what changes on it reaches the file. */

const CANVAS = ".work/canvas/ideas.excalidraw.json";
const ON_DISK = JSON.stringify({
  type: "excalidraw",
  version: 2,
  source: "align",
  elements: [{ id: "from-disk", type: "rectangle", x: 0, y: 0, width: 80, height: 40 }],
  appState: {},
  files: {},
});
const LINKED_PAGES = JSON.stringify({
  type: "excalidraw",
  version: 2,
  source: "align",
  elements: [
    { id: "login", type: "frame", name: "登录页", x: 0, y: 0, width: 480, height: 360 },
    { id: "login-paper", type: "rectangle", frameId: "login", x: 0, y: 0, width: 480, height: 360 },
    {
      id: "continue",
      type: "rectangle",
      frameId: "login",
      x: 160,
      y: 230,
      width: 160,
      height: 44,
      link: "https://align.local/prototype-page/home",
      boundElements: [{ id: "continue-label", type: "text" }],
    },
    {
      id: "continue-label",
      type: "text",
      frameId: "login",
      containerId: "continue",
      x: 210,
      y: 242,
      width: 60,
      height: 20,
      text: "继续",
      originalText: "继续",
      fontSize: 16,
    },
    { id: "home", type: "frame", name: "首页", x: 620, y: 0, width: 480, height: 360 },
    { id: "home-paper", type: "rectangle", frameId: "home", x: 620, y: 0, width: 480, height: 360 },
  ],
  appState: {},
  files: {},
});

let host: MockHost;
let view: ReturnType<typeof render>;
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

// happy-dom has no drawing surface; see `stubCanvasDrawing`.
beforeAll(stubCanvasDrawing);

async function boot(scene = "") {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  await host.writeFile(CANVAS, scene);
  host.contextResources = async () => [
    {
      id: "canvas-ideas",
      title: "原型",
      path: CANVAS,
      kind: "canvas",
      ownerId: null,
      state: "draft",
    },
  ];
  view = render(<Workbench host={host} />);
  return openCanvas();
}

async function openCanvas() {
  const nav = within(await screen.findByRole("complementary", { name: "项目导航" }));
  fireEvent.click(nav.getByRole("button", { name: "Align" }));
  fireEvent.click(await screen.findByRole("button", { name: /^上下文/ }));
  const dir = within(await screen.findByRole("complementary", { name: "上下文目录" }));
  fireEvent.click(await dir.findByRole("button", { name: /^原型$/ }));
  return readyTool();
}

async function readyTool() {
  const canvas = await screen.findByRole(
    "region",
    { name: "原型", busy: false },
    { timeout: 10_000 },
  );
  const tool = await within(canvas).findByRole("radio", { name: "矩形" });
  fireEvent.click(tool);
  expect(tool).toHaveProperty("checked", true);
  return tool;
}

/** The one change a keyboard can make to a drawing without a pointer: the grid. */
const toggleGrid = (on: Element) =>
  fireEvent.keyDown(on, { key: "'", code: "Quote", ctrlKey: true, metaKey: true });

it("opens a registered canvas as a drawing, without modes, and writes what changes on it", async () => {
  const tool = await boot();
  expect(screen.queryByRole("radio", { name: "编辑" })).toBeNull();
  expect(screen.queryByRole("radio", { name: "更改" })).toBeNull();

  toggleGrid(tool);
  await waitFor(async () => expect(await host.readFile(CANVAS)).toContain('"type": "excalidraw"'), {
    timeout: 4000,
  });
  const written = JSON.parse(await host.readFile(CANVAS)) as Record<string, unknown>;
  expect(written).toMatchObject({ source: "align", appState: { gridModeEnabled: true } });
  expect(written["elements"]).toEqual([]);
});

it("takes a version written from outside while nothing here is pending, and draws on it", async () => {
  const tool = await boot();
  await host.writeFile(CANVAS, ON_DISK);
  await screen.findByText("已载入外部更新");

  // the next change is saved on top of what arrived, not over it
  toggleGrid(tool);
  await waitFor(
    async () => {
      const scene = JSON.parse(await host.readFile(CANVAS)) as { elements: { id: string }[] };
      expect(scene.elements.map((element) => element.id)).toEqual(["from-disk"]);
    },
    { timeout: 4000 },
  );
});

it("rejects an unrelated external document and opens the canvas again after it is corrected", async () => {
  await boot();
  const unrelated = '{"title":"this is not a drawing"}';
  await host.writeFile(CANVAS, unrelated);
  await screen.findByRole("alert");
  expect(screen.queryByRole("radio", { name: "矩形" })).toBeNull();
  expect(await host.readFile(CANVAS)).toBe(unrelated);
  await host.writeFile(CANVAS, ON_DISK);
  const tool = await readyTool();
  toggleGrid(tool);
  await waitFor(
    async () => expect(JSON.parse(await host.readFile(CANVAS)).appState.gridModeEnabled).toBe(true),
    { timeout: 4000 },
  );
  expect(
    JSON.parse(await host.readFile(CANVAS)).elements.map((item: { id: string }) => item.id),
  ).toEqual(["from-disk"]);
});

it("inserts a page and editable controls, undoes and redoes the insertion, and reopens the saved scene", async () => {
  const tool = await boot(ON_DISK);
  fireEvent.click(screen.getByRole("button", { name: "原型组件" }));
  fireEvent.click(await screen.findByRole("button", { name: "插入桌面页面" }));
  await waitFor(
    async () =>
      expect(
        (JSON.parse(await host.readFile(CANVAS)) as Scene).elements.some((e) => e.type === "frame"),
      ).toBe(true),
    { timeout: 4000 },
  );
  const page = JSON.parse(await host.readFile(CANVAS)) as Scene;
  const frame = page.elements.find((e) => e.type === "frame")!;
  fireEvent.click(screen.getByRole("button", { name: "插入按钮" }));
  await waitFor(
    async () =>
      expect((JSON.parse(await host.readFile(CANVAS)) as Scene).elements.length).toBeGreaterThan(
        page.elements.length,
      ),
    { timeout: 4000 },
  );
  const drawing = JSON.parse(await host.readFile(CANVAS)) as Scene;
  const added = drawing.elements.filter((e) => !page.elements.some((p) => p.id === e.id));
  expect(added.some((e) => e.type === "text")).toBe(true);
  expect(added.every((e) => e.frameId === frame.id)).toBe(true);
  expect(drawing.elements.some((e) => e.id === "from-disk")).toBe(true);

  fireEvent.keyDown(tool, { key: "z", code: "KeyZ", ctrlKey: true, metaKey: true });
  await waitFor(
    async () =>
      expect((JSON.parse(await host.readFile(CANVAS)) as Scene).elements.map((e) => e.id)).toEqual(
        page.elements.map((e) => e.id),
      ),
    { timeout: 4000 },
  );
  fireEvent.keyDown(tool, {
    key: "Z",
    code: "KeyZ",
    ctrlKey: true,
    metaKey: true,
    shiftKey: true,
  });
  await waitFor(
    async () =>
      expect((JSON.parse(await host.readFile(CANVAS)) as Scene).elements.map((e) => e.id)).toEqual(
        drawing.elements.map((e) => e.id),
      ),
    { timeout: 4000 },
  );
  view.unmount();
  view = render(<Workbench host={host} />);
  toggleGrid(await openCanvas());
  await waitFor(
    async () =>
      expect((JSON.parse(await host.readFile(CANVAS)) as Scene).appState.gridModeEnabled).toBe(
        true,
      ),
    { timeout: 4000 },
  );
  const reopened = JSON.parse(await host.readFile(CANVAS)) as Scene;
  expect(reopened.elements.map((e) => e.id)).toEqual(drawing.elements.map((e) => e.id));
  expect(
    reopened.elements
      .filter((e) => added.some((a) => a.id === e.id))
      .every((e) => e.frameId === frame.id),
  ).toBe(true);
});

it("appends an imported drawing and keeps its image when reopened without replacing existing content", async () => {
  await boot(ON_DISK);
  const image =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1cAAAAASUVORK5CYII=";
  const imported = JSON.stringify({
    type: "excalidraw",
    elements: [
      { id: "from-disk", type: "rectangle", x: 0, y: 0, width: 80, height: 40 },
      { id: "image", type: "image", fileId: "image-file", x: 0, y: 60, width: 40, height: 40 },
    ],
    appState: {},
    files: {
      "image-file": { id: "image-file", mimeType: "image/png", dataURL: image, created: 1 },
    },
  });
  fireEvent.change(screen.getByLabelText("导入原型文件"), {
    target: { files: [new File([imported], "reference.excalidraw", { type: "application/json" })] },
  });
  await waitFor(
    async () => expect((JSON.parse(await host.readFile(CANVAS)) as Scene).elements).toHaveLength(3),
    { timeout: 4000 },
  );
  const saved = JSON.parse(await host.readFile(CANVAS)) as Scene;
  expect(new Set(saved.elements.map((e) => e.id)).size).toBe(3);
  expect(saved.elements.some((e) => e.id === "from-disk")).toBe(true);
  const picture = saved.elements.find((e) => e.type === "image")!;
  expect(saved.files[picture.fileId!]!.dataURL).toBe(image);
  view.unmount();
  view = render(<Workbench host={host} />);
  toggleGrid(await openCanvas());
  await waitFor(
    async () =>
      expect((JSON.parse(await host.readFile(CANVAS)) as Scene).appState.gridModeEnabled).toBe(
        true,
      ),
    { timeout: 4000 },
  );
  expect((JSON.parse(await host.readFile(CANVAS)) as Scene).files).toEqual(saved.files);
});

it("opens local help while preserving the eraser shortcut and prototype insertion", async () => {
  const tool = await boot();
  fireEvent.keyDown(tool, { key: "?", code: "Slash", shiftKey: true });
  const helpTab = await screen.findByRole("tab", { name: "使用帮助", selected: true });
  expect(helpTab).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  fireEvent.keyDown(tool, { key: "0", code: "Digit0" });
  expect(screen.getByRole("radio", { name: "橡皮" })).toHaveProperty("checked", true);
  fireEvent.click(screen.getByRole("button", { name: "原型组件" }));
  const controlsTab = await screen.findByRole("tab", { name: "原型组件", selected: true });
  fireEvent.click(controlsTab);
  fireEvent.click(await screen.findByRole("button", { name: "插入内容卡片" }));
  await waitFor(
    async () =>
      expect(
        (JSON.parse(await host.readFile(CANVAS)) as Scene).elements.some((e) => e.type === "text"),
      ).toBe(true),
    { timeout: 4000 },
  );
});

it("presents two saved pages, exposes the hotspot to keyboards and returns to editing", async () => {
  await boot(LINKED_PAGES);
  fireEvent.click(screen.getByRole("button", { name: "演示" }));
  const presentation = await screen.findByRole("toolbar", { name: "原型演示" });
  expect(within(presentation).getByRole("button", { name: "登录页", pressed: true })).toBeTruthy();
  fireEvent.click(within(presentation).getByRole("button", { name: "继续" }));
  expect(within(presentation).getByRole("button", { name: "首页", pressed: true })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("region", { name: "原型" }), { key: "Escape" });
  await screen.findByRole("button", { name: "演示" });
  expect(screen.queryByRole("toolbar", { name: "原型演示" })).toBeNull();
  expect((JSON.parse(await host.readFile(CANVAS)) as Scene).elements).toEqual(
    (JSON.parse(LINKED_PAGES) as Scene).elements,
  );
});

it("shows a deleted target as an unavailable hotspot instead of choosing another page", async () => {
  const scene = JSON.parse(LINKED_PAGES) as Scene;
  const deleted = JSON.stringify({
    type: "excalidraw",
    version: 2,
    source: "align",
    elements: scene.elements.map((element) =>
      element.id === "home" ? { ...element, isDeleted: true } : element,
    ),
    appState: {},
    files: {},
  });
  await boot(deleted);
  fireEvent.click(screen.getByRole("button", { name: "演示" }));
  const presentation = await screen.findByRole("toolbar", { name: "原型演示" });
  const hotspot = within(presentation).getByRole("button", { name: "继续" });
  expect(hotspot).toHaveProperty("disabled", true);
  expect(hotspot.getAttribute("title")).toBe("目标页面已删除");
});

it("prepares a portable image, downloads only on request and leaves the source unchanged", async () => {
  const blobs = new Map<string, Blob>();
  const downloads: { filename: string; blob: Blob }[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    const url = `blob:export-${blobs.size}`;
    blobs.set(url, blob as Blob);
    return url;
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ filename: this.download, blob: blobs.get(this.href)! });
  });
  const tool = await boot(ON_DISK);
  fireEvent.keyDown(tool, { key: "E", metaKey: true, shiftKey: true });
  const dialog = within(await screen.findByRole("dialog", { name: "导出图片" }));
  fireEvent.click(dialog.getByRole("radio", { name: "SVG" }));
  await dialog.findByRole("img", { name: "原型导出预览" });
  expect(downloads).toHaveLength(0);
  fireEvent.click(dialog.getByRole("button", { name: "下载图片" }));
  expect(downloads).toHaveLength(1);
  expect(downloads[0]?.filename).toBe("ideas.svg");
  expect(downloads[0]?.blob.type).toBe("image/svg+xml");
  expect(await downloads[0]!.blob.text()).toContain("<svg");
  fireEvent.click(dialog.getByRole("button", { name: "取消" }));
  expect(screen.queryByRole("dialog", { name: "导出图片" })).toBeNull();
  expect(await host.readFile(CANVAS)).toBe(ON_DISK);
});
