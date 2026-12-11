import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";

/*
 * What a free canvas keeps on disk: Excalidraw's own `.excalidraw` document,
 * so a file under `.work/canvas/` opens on excalidraw.com unchanged. Of the
 * editor's state only the four keys Excalidraw itself exports survive a save —
 * the paper colour and the grid — never a selection, a scroll position, a
 * collaborator or an open dialog. Deleted elements and the image files they
 * alone referred to are dropped the way Excalidraw's export drops them.
 */

export const SCENE_TYPE = "excalidraw";
export const SCENE_VERSION = 2;
export const SCENE_SOURCE = "align";

/** A scene file by name: what opens as a canvas even before it is registered. */
export function isCanvasPath(path: string): boolean {
  return /\.excalidraw\.json$/i.test(path);
}

export interface Scene {
  elements: readonly ExcalidrawElement[];
  appState: Partial<AppState>;
  files: BinaryFiles;
}

interface SceneFile extends Scene {
  type: string;
  version: number;
  source: string;
}

/** The appState a drawing is made of, as opposed to the session around it. */
const KEPT_APP_STATE = ["viewBackgroundColor", "gridSize", "gridStep", "gridModeEnabled"] as const;

export const EMPTY_SCENE: Scene = { elements: [], appState: {}, files: {} };

/** The file a new canvas starts as; the same bytes `serializeScene` gives for nothing drawn. */
export const EMPTY_SCENE_TEXT = serializeScene([], {}, {});

/**
 * Turns the editor's live state into the file text. Pure and deterministic:
 * the same scene always serialises to the same bytes, which is what lets a
 * caller compare two serialisations to know whether anything changed.
 */
export function serializeScene(
  elements: readonly ExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles,
): string {
  const kept = elements
    .filter((element) => !element.isDeleted)
    // the point still being drawn is editor state, not part of the line
    .map((element) =>
      element.type === "arrow" || element.type === "line"
        ? { ...element, lastCommittedPoint: null }
        : element,
    );
  const referenced: BinaryFiles = {};
  for (const element of kept) {
    if (element.type !== "image" || !element.fileId) continue;
    const file = files[element.fileId];
    if (file) referenced[element.fileId] = file;
  }
  const drawing: Partial<AppState> = {};
  for (const key of KEPT_APP_STATE) {
    const value = appState[key];
    if (value !== undefined) Object.assign(drawing, { [key]: value });
  }
  const scene: SceneFile = {
    type: SCENE_TYPE,
    version: SCENE_VERSION,
    source: SCENE_SOURCE,
    elements: kept,
    appState: drawing,
    files: referenced,
  };
  return `${JSON.stringify(scene, null, 2)}\n`;
}

/**
 * Reads a scene file. An empty file is an empty canvas — a canvas registered
 * before anyone drew on it — and anything that is not an Excalidraw document
 * is refused rather than silently emptied, so a save can never overwrite a
 * file the parser did not understand.
 */
export function parseScene(text: string): Scene {
  if (!text.trim()) return EMPTY_SCENE;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("not valid JSON");
  }
  if (!isRecord(data) || (data["type"] !== undefined && data["type"] !== SCENE_TYPE))
    throw new Error("not an Excalidraw scene");
  if (!Array.isArray(data["elements"])) throw new Error("scene elements must be an array");
  const elements = data["elements"] as ExcalidrawElement[];
  const appState = isRecord(data["appState"]) ? (data["appState"] as Partial<AppState>) : {};
  const files = isRecord(data["files"]) ? (data["files"] as BinaryFiles) : {};
  return { elements, appState, files };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Whether a version of the file read from disk may replace what the canvas
 * shows: only when it is news to the canvas and nothing here is waiting to be
 * written. A pending draft is the person's — the save session reports the
 * disagreement as a conflict and they decide which version survives.
 */
export function acceptsDisk(
  disk: string | null,
  shown: string,
  save: { state: "clean" | "dirty" | "saving" | "saved"; conflict: boolean },
): boolean {
  if (disk === null || disk === shown || save.conflict) return false;
  return save.state !== "dirty" && save.state !== "saving";
}
