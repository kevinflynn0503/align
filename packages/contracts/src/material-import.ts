import type { ContentVersion } from "./content.js";
import type { ProjectNote } from "./host.js";

export const MAX_IMPORTED_MATERIAL_BYTES = 15 * 1024 * 1024;

export type ProjectMaterialImportInput =
  | { readonly kind: "web"; readonly url: string }
  | { readonly kind: "pdf"; readonly name: string; readonly dataBase64: string };

/** Bytes returned only after the desktop shell's explicit PDF picker. */
export interface PickedPdfMaterial {
  readonly name: string;
  readonly dataBase64: string;
}

/** Provenance lives with the canonical note, not in a second content record. */
export type ProjectMaterialSource =
  | {
      readonly schema: 1;
      readonly kind: "web";
      readonly source: string;
      readonly finalUrl: string;
      readonly importedAt: string;
      readonly sourceHash: string;
    }
  | {
      readonly schema: 1;
      readonly kind: "pdf";
      readonly source: string;
      readonly importedAt: string;
      readonly sourceHash: string;
      readonly attachmentPath: string;
      readonly pageCount: number;
    };

export interface ImportedProjectMaterial {
  readonly note: ProjectNote;
  readonly source: ProjectMaterialSource;
  /** Immutable immediately after import; canvas/conversation reuse this note identity and revision. */
  readonly version: ContentVersion;
}

const marker = /^<!-- align-material:(\{[^\n]+\}) -->$/m;

export function materialSourceMarker(source: ProjectMaterialSource): string {
  return `<!-- align-material:${JSON.stringify(source).replaceAll("--", "\\u002d\\u002d")} -->`;
}

/** Invalid or hand-written metadata never turns an ordinary note into a material. */
export function projectMaterialSource(markdown: string): ProjectMaterialSource | undefined {
  const raw = marker.exec(markdown)?.[1];
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (
      value.schema !== 1 ||
      !["web", "pdf"].includes(String(value.kind)) ||
      typeof value.source !== "string" ||
      typeof value.importedAt !== "string" ||
      typeof value.sourceHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(value.sourceHash)
    )
      return undefined;
    if (value.kind === "web") {
      if (typeof value.finalUrl !== "string") return undefined;
      return value as unknown as Extract<ProjectMaterialSource, { kind: "web" }>;
    }
    if (
      typeof value.attachmentPath !== "string" ||
      !/^\.work\/materials\/[a-f0-9]{64}\.pdf$/.test(value.attachmentPath) ||
      typeof value.pageCount !== "number" ||
      !Number.isSafeInteger(value.pageCount) ||
      value.pageCount < 1
    )
      return undefined;
    return value as unknown as Extract<ProjectMaterialSource, { kind: "pdf" }>;
  } catch {
    return undefined;
  }
}

/** Metadata is UI/Host provenance; model context receives only the user-facing note. */
export function projectMaterialBody(markdown: string): string {
  return markdown
    .replace(marker, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
