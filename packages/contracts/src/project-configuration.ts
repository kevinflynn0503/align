export const PROJECT_NAVIGATION_IDS = [
  "chat",
  "notes",
  "feedback",
  "space",
  "work",
  "requirements",
  "bugs",
  "code",
  "context",
  "memories",
  "ui-kit",
] as const;

export type ProjectNavigationId = (typeof PROJECT_NAVIGATION_IDS)[number] | `view:${string}`;

export interface ProjectTemplateOptions {
  readonly templateId?: string;
  /** Language for Host-written text of a project created by this open; an existing project keeps its own. */
  readonly language?: "zh" | "en";
}
export interface ProjectTemplate {
  readonly id: string;
  readonly version: string;
  readonly title: string;
  readonly description: string;
  readonly types: readonly string[];
  readonly views: readonly string[];
  readonly collections: readonly string[];
}

/**
 * One place a submission can have come from, as a feedback view declares it.
 * `match` holds the lower-case words looked for inside a source's own
 * `origin.kind`; an origin that names none of them takes whatever is left, so it
 * is the fallback and comes last. Without this the badge words lived in the
 * screen and in the Python renderer, in two languages, and drifted.
 */
export interface ProjectFeedbackOrigin {
  readonly key: string;
  readonly label: string;
  readonly match?: readonly string[];
}

export interface ProjectDefinitionView {
  readonly id: string;
  readonly label: string;
  readonly purpose: string;
  readonly source: "nodes" | "context" | "runtime" | string;
  readonly renderer?: "work" | "table" | "context" | "feedback" | "unavailable";
  /** Resolved presentation capabilities; omitted by older Hosts. Not a persisted override. */
  readonly workModes?: readonly ("tree" | "board" | "list" | "table")[];
  readonly tableId?: string;
  readonly collectionId?: string;
  readonly types?: readonly string[];
  readonly roles?: readonly string[];
  /** Declared feedback origins, in order; a feedback view that declares none omits this. */
  readonly origins?: readonly ProjectFeedbackOrigin[];
  readonly sidebarNavigationId?: ProjectNavigationId;
}

export interface ProjectConfiguration {
  readonly template?: { readonly id: string; readonly version: string };
  readonly definition: {
    readonly path: string;
    readonly name: string;
    readonly description: string;
    readonly scenario: "product-development" | "research" | "custom";
    readonly typeIds: readonly string[];
    readonly views: readonly ProjectDefinitionView[];
  };
  readonly navigation: {
    readonly revision: string;
    readonly items: readonly {
      readonly id: ProjectNavigationId;
      readonly visible: boolean;
      readonly label?: string;
      readonly viewId?: string;
    }[];
  };
}

export interface SaveProjectNavigationInput {
  readonly expectedRevision: string;
  readonly items: readonly {
    readonly id: ProjectNavigationId;
    readonly visible: boolean;
  }[];
}
