import {
  contentKey,
  validDocumentAnchor,
  type Annotation,
  type AnnotationInput,
  type ContentVersion,
  type DocumentAnnotationAnchor,
} from "@align/contracts";

/** Decode the optional version binding without guessing fields on legacy records. */
export function documentAnchorOf(value: unknown): DocumentAnnotationAnchor | undefined {
  if (value === undefined || value === null) return undefined;
  if (!validDocumentAnchor(value)) throw new Error("Invalid document annotation anchor");
  return value;
}

export function annotationAnchorFields(input: {
  readonly quote: string;
  readonly anchor: unknown;
}): Pick<Annotation, "anchor"> {
  const anchor = documentAnchorOf(input.anchor);
  if (!anchor) return {};
  if (anchor.quote !== input.quote) throw new Error("Annotation quote does not match its anchor");
  return { anchor };
}

/** The immutable version must belong to the same registered source and path as the note. */
export function verifyAnnotationVersion(input: AnnotationInput, version: ContentVersion): void {
  const anchor = documentAnchorOf(input.anchor);
  if (!anchor) return;
  if (
    contentKey(anchor.ref) !== contentKey(version.ref) ||
    anchor.revision !== version.revision ||
    version.path !== input.path ||
    anchor.quote !== input.quote
  )
    throw new Error("Annotation is not bound to this document version");
}
