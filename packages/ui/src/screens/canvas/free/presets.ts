import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  FONT_FAMILY,
  getCommonBounds,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { msg } from "../../../lib/i18n.js";

export type PrototypePreset = "desktop" | "mobile" | "button" | "input" | "card" | "text";

/** Defaults affect the next drawing only; an existing scene keeps every authored style. */
export const PROTOTYPE_DRAWING_DEFAULTS: Partial<AppState> = {
  currentItemRoughness: 0,
  currentItemStrokeWidth: 1,
  currentItemStrokeStyle: "solid",
  currentItemFillStyle: "solid",
  currentItemRoundness: "sharp",
  currentItemFontFamily: FONT_FAMILY.Helvetica,
  currentItemFontSize: 16,
};

export function prototypePresets() {
  return [
    { id: "desktop", label: msg("桌面页面"), detail: "960 × 640" },
    { id: "mobile", label: msg("手机页面"), detail: "375 × 812" },
    { id: "button", label: msg("按钮"), detail: msg("可编辑文字") },
    { id: "input", label: msg("输入框"), detail: msg("标签与占位文字") },
    { id: "card", label: msg("内容卡片"), detail: msg("标题、正文与操作") },
    { id: "text", label: msg("文字说明"), detail: msg("双击编辑") },
  ] satisfies { id: PrototypePreset; label: string; detail: string }[];
}

/** Original wireframe primitives, created through the public Excalidraw skeleton API. */
function skeleton(preset: PrototypePreset, appState: AppState): ExcalidrawElementSkeleton[] {
  const ink = appState.currentItemStrokeColor;
  const paper = appState.viewBackgroundColor;
  const shape = {
    strokeColor: ink,
    backgroundColor: "transparent",
    fillStyle: "solid" as const,
    strokeStyle: "solid" as const,
    strokeWidth: 1,
    roughness: 0,
    roundness: null,
  };
  const label = (text: string, size = 16) => ({
    text,
    fontFamily: FONT_FAMILY.Helvetica,
    fontSize: size,
    strokeColor: ink,
  });
  const text = (value: string, x: number, y: number, size = 16): ExcalidrawElementSkeleton => ({
    type: "text",
    x,
    y,
    ...shape,
    ...label(value, size),
  });
  const button = (x: number, y: number, width = 128): ExcalidrawElementSkeleton => ({
    type: "rectangle",
    x,
    y,
    width,
    height: 40,
    ...shape,
    backgroundColor: ink,
    label: { ...label(msg("按钮")), strokeColor: paper },
  });
  if (preset === "desktop" || preset === "mobile") {
    const width = preset === "desktop" ? 960 : 375;
    const height = preset === "desktop" ? 640 : 812;
    return [
      {
        type: "rectangle",
        id: "page",
        x: 1,
        y: 1,
        width,
        height,
        ...shape,
        backgroundColor: paper,
      },
      {
        type: "rectangle",
        id: "header",
        x: 1,
        y: 1,
        width,
        height: 56,
        ...shape,
        label: { ...label(msg("页面标题")), textAlign: "left" },
      },
      {
        type: "frame",
        children: ["page", "header"],
        // The converter treats zero coordinates as automatic frame bounds.
        x: 1,
        y: 1,
        width,
        height,
        name: preset === "desktop" ? msg("桌面页面") : msg("手机页面"),
      },
    ];
  }
  if (preset === "button") return [button(0, 0)];
  if (preset === "input")
    return [
      text(msg("字段名称"), 0, 0),
      {
        type: "rectangle",
        x: 0,
        y: 28,
        width: 280,
        height: 44,
        ...shape,
        label: { ...label(msg("请输入内容")), textAlign: "left" },
      },
    ];
  if (preset === "card")
    return [
      { type: "rectangle", x: 0, y: 0, width: 320, height: 200, ...shape, backgroundColor: paper },
      text(msg("卡片标题"), 20, 20, 20),
      text(msg("在这里描述内容"), 20, 64),
      button(20, 140, 112),
    ];
  return [text(msg("双击编辑文字"), 0, 0, 20)];
}

/** Insert at the viewport or inside the selected page, as one undoable action. */
export function insertPrototype(api: ExcalidrawImperativeAPI, preset: PrototypePreset): void {
  const state = api.getAppState();
  if (state.isLoading) return;
  const existing = api.getSceneElements();
  const elements = convertToExcalidrawElements(skeleton(preset, state));
  const [minX, minY, maxX, maxY] = getCommonBounds(elements);
  const center = viewportCoordsToSceneCoords(
    {
      clientX: state.offsetLeft + state.width / 2,
      clientY: state.offsetTop + state.height / 2,
    },
    state,
  );
  const isPage = preset === "desktop" || preset === "mobile";
  const selected = existing.find((element) => state.selectedElementIds[element.id]);
  const selectedFrame =
    selected?.type === "frame"
      ? selected
      : existing.find((element) => element.type === "frame" && element.id === selected?.frameId);
  const frame = isPage
    ? undefined
    : (selectedFrame ??
      existing.find(
        (element) =>
          element.type === "frame" &&
          center.x > element.x &&
          center.x < element.x + element.width &&
          center.y > element.y &&
          center.y < element.y + element.height,
      ));
  let x = frame ? frame.x + 24 : center.x - (maxX - minX) / 2;
  let y = frame ? frame.y + 88 : center.y - (maxY - minY) / 2;
  if (isPage && existing.length) {
    const [left, top, right] = getCommonBounds(existing);
    x = Math.max(left, right + 80);
    y = top;
  } else {
    // Repeated insertion must not put an indistinguishable copy exactly on top.
    while (existing.some((element) => Math.abs(element.x - x) < 8 && Math.abs(element.y - y) < 8)) {
      x += 24;
      y += 24;
    }
  }
  const groupId = crypto.randomUUID();
  const inserted = elements.map((element) => ({
    ...element,
    x: element.x + x - minX,
    y: element.y + y - minY,
    groupIds: isPage ? element.groupIds : [groupId],
    frameId: frame?.id ?? element.frameId,
  }));
  // A frame is painted after its children; retain that order for inserted controls.
  const frameIndex = frame ? existing.findIndex((element) => element.id === frame.id) : -1;
  const all = [...api.getSceneElementsIncludingDeleted()];
  const index = frameIndex < 0 ? all.length : all.findIndex((element) => element.id === frame?.id);
  all.splice(index, 0, ...inserted);
  const selectedIds = Object.fromEntries(
    inserted
      .filter((element) => !isPage || element.type === "frame")
      .map((element) => [element.id, true as const]),
  );
  api.updateScene({
    elements: all,
    appState: {
      selectedElementIds: selectedIds,
      selectedGroupIds: isPage ? {} : { [groupId]: true },
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.setActiveTool({ type: "selection" });
  api.scrollToContent(inserted, { fitToViewport: isPage, viewportZoomFactor: 0.8 });
}
