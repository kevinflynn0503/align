import { CaptureUpdateAction, getCommonBounds, restore } from "@excalidraw/excalidraw";
import type { FileId } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { parseScene, serializeScene } from "./scene.js";

/** Import a local drawing alongside the current one, with independent element and image identities. */
export async function importPrototype(api: ExcalidrawImperativeAPI, file: File): Promise<void> {
  const loaded = restore(parseScene(await file.text()), null, null);
  if (api.getAppState().isLoading) return;
  const source = loaded.elements.filter((element) => !element.isDeleted);
  if (!source.length) return;
  const prefix = crypto.randomUUID();
  const id = (value: string) => `${prefix}-${value}`;
  const existing = api.getSceneElements();
  const [left, top] = getCommonBounds(source);
  const [, existingTop, right] = existing.length ? getCommonBounds(existing) : [0, top, left];
  const shiftX = existing.length ? right + 80 - left : 0;
  const shiftY = existingTop! - top;
  const files: BinaryFiles = {};
  for (const file of Object.values(loaded.files)) {
    const fileId = id(file.id) as FileId;
    files[fileId] = { ...file, id: fileId };
  }
  const inserted = source.map((element) => {
    const next = {
      ...element,
      id: id(element.id),
      x: element.x + shiftX,
      y: element.y + shiftY,
      groupIds: element.groupIds.map(id),
      frameId: element.frameId ? id(element.frameId) : null,
      boundElements:
        element.boundElements?.map((bound) => ({ ...bound, id: id(bound.id) })) ?? null,
    };
    if (next.type === "text") next.containerId = next.containerId ? id(next.containerId) : null;
    if (next.type === "image" && next.fileId) next.fileId = id(next.fileId) as FileId;
    if (next.type === "arrow") {
      if (next.startBinding)
        next.startBinding = { ...next.startBinding, elementId: id(next.startBinding.elementId) };
      if (next.endBinding)
        next.endBinding = { ...next.endBinding, elementId: id(next.endBinding.elementId) };
    }
    return next;
  });
  api.addFiles(Object.values(files));
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...inserted],
    appState: {
      selectedElementIds: Object.fromEntries(inserted.map((element) => [element.id, true])),
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.setActiveTool({ type: "selection" });
  api.scrollToContent(inserted, { fitToViewport: true, viewportZoomFactor: 0.8 });
}

export function exportPrototype(api: ExcalidrawImperativeAPI, name: string): void {
  const blob = new Blob(
    [serializeScene(api.getSceneElements(), api.getAppState(), api.getFiles())],
    {
      type: "application/json",
    },
  );
  downloadBlob(blob, `${name}.excalidraw`);
}

/** A regular download works in both the desktop shell and embedded browsers. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Embedded browsers may consume the URL after the click task completes.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
