import { newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

export const PAGE_LINK_PREFIX = "https://align.local/prototype-page/";

export interface PrototypePage {
  id: string;
  title: string;
}

export interface PrototypeHotspot {
  id: string;
  label: string;
  pageId: string | null;
  targetId: string;
  valid: boolean;
}

export function pageLink(targetId: string): string {
  return `${PAGE_LINK_PREFIX}${encodeURIComponent(targetId)}`;
}

export function pageLinkTarget(link: string | null | undefined): string | null {
  if (!link?.startsWith(PAGE_LINK_PREFIX)) return null;
  try {
    const encoded = link.slice(PAGE_LINK_PREFIX.length);
    if (!encoded || encoded.includes("/") || encoded.includes("?") || encoded.includes("#"))
      return null;
    const id = decodeURIComponent(encoded);
    return id && id.length <= 256 ? id : null;
  } catch {
    return null;
  }
}

export function prototypePages(elements: readonly ExcalidrawElement[]): PrototypePage[] {
  const pages: PrototypePage[] = [];
  for (const element of elements) {
    if (element.isDeleted || element.type !== "frame") continue;
    pages.push({ id: element.id, title: element.name?.trim() || String(pages.length + 1) });
  }
  return pages;
}

function selectedShape(
  elements: readonly ExcalidrawElement[],
  selectedIds: Readonly<Record<string, boolean>>,
): ExcalidrawElement | null {
  const byId = new Map(elements.map((element) => [element.id, element]));
  const selected = elements.filter((element) => !element.isDeleted && selectedIds[element.id]);
  if (selected.length !== 1) return null;
  const direct = selected[0]!;
  const resolved =
    direct.type === "text" && direct.containerId
      ? (byId.get(direct.containerId) ?? direct)
      : direct;
  if (
    resolved.type === "frame" ||
    resolved.type === "arrow" ||
    resolved.type === "line" ||
    resolved.type === "freedraw"
  )
    return null;
  return resolved;
}

export function selectedPrototypeShape(
  elements: readonly ExcalidrawElement[],
  selectedIds: Readonly<Record<string, boolean>>,
): ExcalidrawElement | null {
  return selectedShape(elements, selectedIds);
}

export function withPageTarget(
  elements: readonly ExcalidrawElement[],
  selectedIds: Readonly<Record<string, boolean>>,
  targetId: string | null,
): ExcalidrawElement[] | null {
  const selected = selectedShape(elements, selectedIds);
  if (!selected) return null;
  return elements.map((element) =>
    element.id === selected.id
      ? newElementWith(element, { link: targetId ? pageLink(targetId) : null })
      : element,
  );
}

function hotspotLabel(element: ExcalidrawElement, elements: readonly ExcalidrawElement[]): string {
  if (element.type === "text" && element.text.trim()) return element.text.trim();
  const label = elements.find(
    (candidate) =>
      candidate.type === "text" && !candidate.isDeleted && candidate.containerId === element.id,
  );
  return label?.type === "text" && label.text.trim() ? label.text.trim() : "";
}

export function prototypeHotspots(
  elements: readonly ExcalidrawElement[],
  currentPageId: string,
): PrototypeHotspot[] {
  const pages = new Set(prototypePages(elements).map((page) => page.id));
  return elements.flatMap((element) => {
    if (element.isDeleted || element.frameId !== currentPageId) return [];
    const targetId = pageLinkTarget(element.link);
    if (!targetId) return [];
    return [
      {
        id: element.id,
        label: hotspotLabel(element, elements),
        pageId: element.frameId,
        targetId,
        valid: pages.has(targetId),
      },
    ];
  });
}
