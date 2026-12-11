import type { ContextResource } from "./objects.js";

/** Identity is independent of where a card happens to be displayed. */
export interface ContentRef {
  readonly kind: "work" | "note" | "context" | "asset" | "canvas" | "decision";
  readonly id: string;
}
export interface ContentVersion {
  readonly ref: ContentRef;
  readonly revision: string;
  readonly title: string;
  readonly format: "markdown" | "text" | "image";
  readonly body: string;
  readonly path?: string;
}
export interface ContentAdoption {
  readonly id: string;
  readonly ref: ContentRef;
  readonly revision: string;
  readonly title: string;
  readonly adoptedAt: string;
}
export interface WorkMaterials {
  readonly workId: string;
  readonly revision: string;
  readonly refs: readonly ContentRef[];
  readonly adoptions: readonly ContentAdoption[];
}
export interface AdoptContentInput {
  readonly workId: string;
  readonly requestId: string;
  readonly ref: ContentRef;
  readonly revision: string;
  readonly expectedWorkRevision: string;
}

export const contentKey = (ref: ContentRef): string => `${ref.kind}:${ref.id}`;
export function validContentRef(value: unknown): value is ContentRef {
  if (!value || typeof value !== "object") return false;
  const ref = value as ContentRef;
  return (
    ["work", "note", "context", "asset", "canvas", "decision"].includes(ref.kind) &&
    typeof ref.id === "string" &&
    ref.id.length > 0 &&
    ref.id.length <= 1024
  );
}
/** The same bytes determine a version in the Host and the browser's mock. */
export function contentVersionPayload(version: Omit<ContentVersion, "revision">): string {
  return JSON.stringify({
    ref: { kind: version.ref.kind, id: version.ref.id },
    title: version.title,
    format: version.format,
    body: version.body,
  });
}
export async function contentRevision(version: Omit<ContentVersion, "revision">): Promise<string> {
  const bytes = new TextEncoder().encode(contentVersionPayload(version));
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}

/** Shared with the work detail: a module's registered body is its only editable source. */
export function canonicalWorkBodyPath(
  node: { readonly id: string; readonly docs: readonly string[] },
  resources: readonly ContextResource[],
): string | undefined {
  const candidates = resources.filter(
    (resource) =>
      resource.ownerId === node.id &&
      resource.kind === "document" &&
      resource.navigation !== false &&
      /\.(md|markdown|txt)$/i.test(resource.path),
  );
  return (
    candidates.find((resource) =>
      /^\.work\/modules\/[^/]+\.(md|markdown|txt)$/i.test(resource.path),
    )?.path ?? candidates.find((resource) => resource.path === node.docs[0])?.path
  );
}
