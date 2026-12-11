import { tableDefinitions } from "./workflow-tables.js";
import type {
  ProjectDefinitionView,
  ProjectFeedbackOrigin,
  ProjectNavigationId,
} from "@align/contracts";
import { PROJECT_NAVIGATION_IDS } from "@align/contracts";
import {
  object,
  records,
  strings,
  text,
  type Value,
  type WorkflowState,
} from "./workflow-store.js";

const builtin = new Set<string>(PROJECT_NAVIGATION_IDS);
const renderers = new Set(["work", "table", "context", "feedback"]);
const legacyTypes: Record<string, string> = { requirements: "feature", bugs: "issue" };

/**
 * The declared feedback origins, in the order they are tried. An origin that
 * names no `match` word takes whatever is left, so at most one may do that and
 * it has to be last — otherwise the origins behind it could never be reached.
 */
function viewOrigins(raw: unknown, id: string): ProjectFeedbackOrigin[] {
  const declared = records(raw);
  const origins = declared.map((entry, index) => {
    const key = text(entry.key);
    const label = text(entry.label);
    const match = strings(entry.match);
    if (!key || !label) throw new Error("Feedback origin needs a key and a label: " + id);
    if (match.length === 0 && index !== declared.length - 1)
      throw new Error("Only the last feedback origin may match anything: " + id);
    return { key, label, ...(match.length ? { match } : {}) };
  });
  if (new Set(origins.map((origin) => origin.key)).size !== origins.length)
    throw new Error("Duplicate feedback origin: " + id);
  return origins;
}

/** Resolve the finite presentation vocabulary without changing existing work identities. */
function rendererOf(view: Value, tableId: string, source: string, kinds: string[]): string {
  return (
    text(view.renderer) ||
    (tableId
      ? "table"
      : source === "nodes"
        ? "work"
        : kinds.includes("feedback")
          ? "feedback"
          : "context")
  );
}

/** The feedback collections the definition's views read, by id (one rule with definitionViews). */
export function declaredFeedbackCollections(state: WorkflowState): string[] {
  const tables = tableDefinitions(state);
  const ids: string[] = [];
  for (const [id, raw] of Object.entries(object(state.definition.views))) {
    const view = object(raw);
    const source = text(view.source) || "nodes";
    const tableId = text(view.table_id) || (Object.hasOwn(tables, id) ? id : "");
    if (rendererOf(view, tableId, source, strings(view.kinds)) !== "feedback") continue;
    ids.push(text(view.collection_id) || "feedback");
  }
  return ids;
}

export function definitionViews(state: WorkflowState): ProjectDefinitionView[] {
  const tables = tableDefinitions(state);
  return Object.entries(object(state.definition.views)).map(([id, raw]) => {
    const view = object(raw);
    if (view.renderer !== undefined && !text(view.source))
      throw new Error("Project view requires a source: " + id);
    const source = text(view.source) || "nodes";
    if (!view.renderer && source === "runtime")
      return {
        id,
        label: text(view.label) || id,
        purpose: text(view.purpose),
        source,
        renderer: "unavailable",
      };
    const tableId = text(view.table_id) || (Object.hasOwn(tables, id) ? id : "");
    const kinds = strings(view.kinds);
    const renderer = rendererOf(view, tableId, source, kinds);
    if (!renderers.has(renderer) || (source !== "nodes" && source !== "context"))
      throw new Error("Unsupported project view: " + id);
    if ((renderer === "work" || renderer === "table") !== (source === "nodes"))
      throw new Error("Project view source does not match renderer: " + id);
    const types = strings(view.types);
    const roles = strings(view.roles);
    if (
      types.some((type) => !state.types.some((entry) => entry.id === type)) ||
      roles.some((role) => !["project", "scope", "work", "task"].includes(role))
    )
      throw new Error("Unknown project view type or role: " + id);
    if (renderer === "table") {
      if (view.renderer !== undefined && !text(view.table_id))
        throw new Error("Table view requires table_id: " + id);
      if (!Object.hasOwn(tables, tableId)) throw new Error("Unknown view table: " + tableId);
      const type = text(object(tables[tableId]).node_type) || legacyTypes[tableId];
      if (
        !state.types.some((entry) => entry.id === type && entry.role === "work") ||
        (types.length > 0 && (types.length !== 1 || types[0] !== type)) ||
        (roles.length > 0 && !roles.includes("work"))
      )
        throw new Error("Table view requires its declared work type: " + id);
    }
    const collectionId = text(view.collection_id) || (renderer === "feedback" ? "feedback" : "");
    if (
      renderer === "feedback" &&
      !records(state.context.collections).some(
        (entry) => entry.id === collectionId && entry.kind === "feedback",
      )
    )
      throw new Error("Unknown feedback collection: " + collectionId);
    const origins = renderer === "feedback" ? viewOrigins(view.origins, id) : [];
    const treeOnly =
      view.renderer !== undefined &&
      state.types.some(
        (type) =>
          type.role !== "task" &&
          (!types.length || types.includes(type.id)) &&
          (!roles.length || roles.includes(type.role)),
      );
    return {
      id,
      label: text(view.label) || id,
      purpose: text(view.purpose),
      source,
      renderer: renderer as NonNullable<ProjectDefinitionView["renderer"]>,
      types,
      roles,
      ...(renderer === "work"
        ? {
            workModes: treeOnly
              ? (["tree"] as const)
              : (["tree", "board", "list", "table"] as const),
          }
        : {}),
      ...(tableId ? { tableId } : {}),
      ...(collectionId ? { collectionId } : {}),
      ...(origins.length ? { origins } : {}),
      sidebarNavigationId: (builtin.has(id) ? id : `view:${id}`) as ProjectNavigationId,
    };
  });
}

export function definitionNavigation(
  state: WorkflowState,
  views: readonly ProjectDefinitionView[],
) {
  const configured = state.definition.navigation;
  const declared =
    configured === undefined
      ? PROJECT_NAVIGATION_IDS.filter((id) => {
          if (id === "feedback") return views.some((view) => view.renderer === "feedback");
          if (id === "requirements" || id === "bugs")
            return views.some((view) => view.tableId === id);
          return true;
        })
      : strings(configured);
  if (!Array.isArray(configured) && configured !== undefined)
    throw new Error("Invalid definition navigation");
  if (Array.isArray(configured) && declared.length !== configured.length)
    throw new Error("Invalid definition navigation");
  // Platform members are no longer configurable project navigation. Read old
  // definitions without rewriting them; all remaining targets stay strict.
  const ids = declared.filter((id) => id !== "agents");
  // Apps added after a definition was written stay visible: list them after notes.
  for (const app of ["memories", "ui-kit"] as const)
    if (!ids.includes(app)) {
      const notes = ids.indexOf("notes");
      ids.splice(notes < 0 ? ids.length : notes + 1, 0, app);
    }
  if (new Set(ids).size !== ids.length) throw new Error("Invalid definition navigation");
  return ids.map((id) => {
    const view = views.find((entry) => entry.sidebarNavigationId === id);
    if (id.startsWith("view:") && view && !["table", "work"].includes(view.renderer ?? ""))
      throw new Error("Unsupported navigation renderer: " + id);
    if ((!builtin.has(id) && !view) || (["requirements", "bugs", "feedback"].includes(id) && !view))
      throw new Error("Unknown navigation target: " + id);
    return {
      id: id as ProjectNavigationId,
      visible: true,
      ...(view ? { label: view.label, viewId: view.id } : {}),
    };
  });
}
