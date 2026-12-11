import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { describe, expect, it } from "vitest";

import { acceptsDisk, EMPTY_SCENE, parseScene, serializeScene } from "./scene.js";

/* What a free canvas keeps on disk, and when a version from disk may replace the drawing. */

const element = (shape: Record<string, unknown>) =>
  ({ id: String(shape["id"] ?? "e"), isDeleted: false, ...shape }) as unknown as ExcalidrawElement;
const state = (values: Record<string, unknown>) => values as Partial<AppState>;
const image = (id: string) =>
  ({ id, mimeType: "image/png", dataURL: `data:image/png;base64,${id}`, created: 1 }) as never;

describe("the scene file", () => {
  it("is Excalidraw's own document, so it opens elsewhere and reads back as drawn", () => {
    const drawn = [
      element({ id: "box", type: "rectangle", x: 10, y: 20, width: 100, height: 50 }),
      element({ id: "note", type: "text", text: "先做这个" }),
    ];
    const text = serializeScene(drawn, state({ viewBackgroundColor: "#fffce8" }), {});
    const file = JSON.parse(text) as { type: string; version: number; source: string };
    expect(file).toMatchObject({ type: "excalidraw", version: 2, source: "align" });
    const back = parseScene(text);
    expect(back.elements.map((e) => e.id)).toEqual(["box", "note"]);
    expect(back.appState.viewBackgroundColor).toBe("#fffce8");
  });

  it("leaves out what was deleted, and the images only deleted elements used", () => {
    const files: BinaryFiles = {
      kept: image("kept"),
      gone: image("gone"),
      orphan: image("orphan"),
    };
    const text = serializeScene(
      [
        element({ id: "a", type: "image", fileId: "kept" }),
        element({ id: "b", type: "image", fileId: "gone", isDeleted: true }),
        element({ id: "c", type: "rectangle", isDeleted: true }),
      ],
      {},
      files,
    );
    const back = parseScene(text);
    expect(back.elements.map((e) => e.id)).toEqual(["a"]);
    expect(Object.keys(back.files)).toEqual(["kept"]);
  });

  it("keeps the paper and the grid but nothing of the editing session", () => {
    const text = serializeScene(
      [],
      state({
        viewBackgroundColor: "#ffffff",
        gridSize: 20,
        gridStep: 5,
        gridModeEnabled: true,
        scrollX: 300,
        zoom: { value: 2 },
        selectedElementIds: { box: true },
        collaborators: new Map(),
        openDialog: { name: "help" },
      }),
      {},
    );
    expect(parseScene(text).appState).toEqual({
      viewBackgroundColor: "#ffffff",
      gridSize: 20,
      gridStep: 5,
      gridModeEnabled: true,
    });
  });

  it("gives the same bytes for the same drawing, whatever point an arrow was being drawn from", () => {
    const arrow = (lastCommittedPoint: unknown) =>
      element({
        id: "arrow",
        type: "arrow",
        points: [
          [0, 0],
          [40, 40],
        ],
        lastCommittedPoint,
      });
    const first = serializeScene([arrow([40, 40])], state({ gridSize: 20 }), {});
    const second = serializeScene([arrow(null)], state({ gridSize: 20 }), {});
    expect(first).toBe(second);
    expect(serializeScene([arrow(null)], state({ gridSize: 40 }), {})).not.toBe(first);
  });

  it("keeps an internal page target on its hotspot when saved and reopened", () => {
    const text = serializeScene(
      [
        element({ id: "page-a", type: "frame", name: "A" }),
        element({
          id: "hotspot",
          type: "rectangle",
          frameId: "page-a",
          link: "https://align.local/prototype-page/page-b",
        }),
        element({ id: "page-b", type: "frame", name: "B" }),
      ],
      {},
      {},
    );
    expect(parseScene(text).elements.find((item) => item.id === "hotspot")?.link).toBe(
      "https://align.local/prototype-page/page-b",
    );
  });

  it("opens an empty file as an empty canvas and refuses anything that is not a scene", () => {
    expect(parseScene("")).toEqual(EMPTY_SCENE);
    expect(parseScene(" \n")).toEqual(EMPTY_SCENE);
    expect(parseScene('{"elements":[{"id":"x","type":"ellipse"}]}').elements).toHaveLength(1);
    expect(() => parseScene("{ not json")).toThrow();
    expect(() => parseScene('{"type":"tldraw","elements":[]}')).toThrow();
    expect(() => parseScene("[]")).toThrow();
    expect(() => parseScene('{"title":"a different document"}')).toThrow();
    expect(() => parseScene('{"type":"excalidraw","elements":null}')).toThrow();
  });
});

describe("a version read from disk", () => {
  const shown = serializeScene([], {}, {});
  const other = serializeScene([element({ id: "new", type: "ellipse" })], {}, {});

  it("replaces the drawing only when it is new and nothing here is waiting to be written", () => {
    expect(acceptsDisk(other, shown, { state: "clean", conflict: false })).toBe(true);
    expect(acceptsDisk(other, shown, { state: "saved", conflict: false })).toBe(true);
    expect(acceptsDisk(shown, shown, { state: "clean", conflict: false })).toBe(false);
    expect(acceptsDisk(null, shown, { state: "clean", conflict: false })).toBe(false);
  });

  it("waits while a draft is pending or being written, and while a conflict is undecided", () => {
    expect(acceptsDisk(other, shown, { state: "dirty", conflict: false })).toBe(false);
    expect(acceptsDisk(other, shown, { state: "saving", conflict: false })).toBe(false);
    expect(acceptsDisk(other, shown, { state: "clean", conflict: true })).toBe(false);
  });
});
