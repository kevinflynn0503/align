import { CONTEXT_STATUSES, contextHealth } from "@align/contracts";
import type { ContextHealthReport, ContextResource, ContextStatus } from "@align/contracts";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

import { containedContextFile, contextPath } from "./context-assets.js";
import { type WorkflowState, type WorkflowStore, nodeOf, records, text } from "./workflow-store.js";

/*
 * `.work/context.yaml` belongs to the Host: these are the only writes an Agent's
 * `context.*` commands reach, each one a single queued, validated mutation.
 */

export interface RegisterContextInput {
  readonly path: string;
  readonly title: string;
  readonly kind?: string;
  /** For a component: the named export to preview; absent means the default export. */
  readonly exportName?: string;
  readonly owner?: string;
  readonly status?: string;
}

const today = (): string => new Date().toISOString().slice(0, 10);

function slug(state: WorkflowState, title: string, path: string): string {
  const base =
    (title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join("-").slice(0, 40) ||
    (path.split("/").pop() ?? "doc").replace(/\.[^.]+$/, "");
  const taken = new Set(state.contextItems.map((item) => text(item.id)));
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (!taken.has(id)) return id;
  }
}

/** The top-level node (a channel) above `ownerId`; null for the project itself. */
function channelOf(state: WorkflowState, ownerId: string | null): string | null {
  let id = ownerId;
  while (id && id !== state.rootId) {
    const node = state.nodes.find((n) => text(n.id) === id);
    if (!node || text(node.parent) === state.rootId) return id;
    id = text(node.parent);
  }
  return null;
}

export async function registerContext(
  store: WorkflowStore,
  input: RegisterContextInput,
): Promise<ContextResource> {
  const title = input.title.trim();
  if (!title) throw new Error("A context entry requires a title");
  const status = (input.status ?? "draft") as ContextStatus;
  if (status === "archived" || !CONTEXT_STATUSES.includes(status))
    throw new Error("status must be draft or adopted");
  const path = contextPath(store.root, input.path);
  const real = await containedContextFile(store.root, path).catch(() => null);
  if (!real || !statSync(real).isFile()) throw new Error(`File does not exist: ${path}`);
  return store.mutate((state) => {
    const owner = input.owner || state.rootId;
    nodeOf(state, owner);
    if (state.resources.some((resource) => resource.path === path))
      throw new Error(`Already registered: ${path}`);
    const id = slug(state, title, path);
    const kind = input.kind?.trim() || "document";
    // A component is registered with its compiled preview: the file must be one the preview can build.
    const exportName = input.exportName?.trim();
    if (exportName && !/^[A-Za-z_$][\w$]*$/.test(exportName))
      throw new Error("export must be a valid identifier");
    if (kind === "component" && !/\.tsx?$/i.test(path))
      throw new Error("A component must be a .ts or .tsx source file");
    const preview =
      kind === "component"
        ? { kind: "component" as const, ...(exportName ? { export: exportName } : {}) }
        : undefined;
    const item = {
      id,
      title,
      owner,
      kind,
      state: status,
      status,
      path,
      ...(preview ? { preview } : {}),
      ...(status === "adopted" ? { verified_at: today() } : {}),
    };
    state.context.items = [...records(state.context.items), item];
    state.contextItems.push(item);
    const resource: ContextResource = {
      id,
      title,
      path,
      kind,
      ownerId: owner,
      state: status,
      status,
      ...(preview
        ? { preview: { kind: "component" as const, ...(exportName ? { exportName } : {}) } }
        : {}),
      ...(status === "adopted" ? { verifiedAt: today() } : {}),
    };
    state.resources.push(resource);
    return resource;
  });
}

export function archiveContext(
  store: WorkflowStore,
  ref: { readonly id?: string; readonly path?: string },
): Promise<ContextResource> {
  return store.mutate((state) => {
    const path = ref.path ? contextPath(store.root, ref.path) : null;
    const item = records(state.context.items).find(
      (candidate) => (ref.id && candidate.id === ref.id) || (path && candidate.path === path),
    );
    if (!item) throw new Error(`Unknown context entry: ${ref.id ?? ref.path ?? ""}`);
    item.status = "archived";
    const resource = state.resources.find((r) => r.id === text(item.id))!;
    const archived: ContextResource = { ...resource, status: "archived" };
    state.resources[state.resources.indexOf(resource)] = archived;
    return archived;
  });
}

/** The `.work/context.yaml` item with this id, kept in step with the resolved resource. */
function contextEntry(state: WorkflowState, id: string): ContextResource {
  const resource = state.resources.find((candidate) => candidate.id === id);
  if (!resource) throw new Error(`Unknown context entry: ${id}`);
  return resource;
}

/** Drops one registration and every reference to it; the file on disk is not touched. */
export function unregisterContext(store: WorkflowStore, id: string): Promise<ContextResource> {
  return store.mutate((state) => {
    const resource = contextEntry(state, id);
    state.contextItems = state.contextItems.filter((item) => text(item.id) !== id);
    state.resources = state.resources.filter((candidate) => candidate.id !== id);
    for (const key of ["items", "collections"])
      if (Array.isArray(state.context[key]))
        state.context[key] = records(state.context[key]).filter((item) => text(item.id) !== id);
    for (const node of state.nodes)
      for (const key of ["depends_on", "affects", "inputs", "outputs"]) {
        const refs = Array.isArray(node[key]) ? (node[key] as unknown[]).map(String) : [];
        if (refs.includes(id)) node[key] = refs.filter((ref) => ref !== id);
      }
    return resource;
  });
}

export function renameContext(
  store: WorkflowStore,
  id: string,
  title: string,
): Promise<ContextResource> {
  const next = title.trim();
  if (!next) throw new Error("A context entry requires a title");
  return store.mutate((state) => {
    const resource = contextEntry(state, id);
    for (const item of [...state.contextItems, ...records(state.context.items)])
      if (text(item.id) === id) item.title = next;
    const renamed: ContextResource = { ...resource, title: next };
    state.resources[state.resources.indexOf(resource)] = renamed;
    return renamed;
  });
}

export async function readContextHealth(store: WorkflowStore): Promise<ContextHealthReport> {
  const state = await store.read();
  return contextHealth({
    resources: state.resources,
    nodeIds: new Set(state.nodes.map((node) => text(node.id))),
    channelOf: (ownerId) => channelOf(state, ownerId),
    fileExists: (path) => existsSync(join(store.root, path)),
    today: today(),
    invalid: state.diagnostics,
  });
}
