import { withWorkWrite } from "./files/write-queue.js";
import type { ContextResource, ContextStatus, WorkTypeDefinition } from "@align/contracts";
import {
  CONTEXT_STATUSES,
  hostText,
  isoDate,
  parseWorkDefinitionTypes,
  workDefinitionDocument,
} from "@align/contracts";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parse, stringify } from "yaml";

import { containedContextFile, contextPath, readBoundedContextFile } from "./context-assets.js";
// Function-only use at call time, so the import cycle with template-definition is safe.
import { declaredFeedbackCollections } from "./template-definition.js";

export type Value = Record<string, unknown>;
export const object = (value: unknown): Value =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Value) : {};
export const text = (value: unknown): string => (typeof value === "string" ? value : "");
export const records = (value: unknown): Value[] => (Array.isArray(value) ? value.map(object) : []);
export const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(text).filter(Boolean) : [];
export const paragraph = (value: unknown): string =>
  Array.isArray(value) ? strings(value).join("\n") : text(value);
export const MAX_INDEX_BYTES = 8 * 1024 * 1024;

export interface WorkflowState {
  config: Value;
  tree: Value;
  definition: Value;
  context: Value;
  rootId: string;
  nodes: Value[];
  types: WorkTypeDefinition[];
  resources: ContextResource[];
  contextItems: Value[];
  /** Values the Host ignored while reading (bad `status` / `verified_at`); `context.health` reports them. */
  diagnostics: string[];
}

/** `status` and `verified_at` of one context entry; a bad value is dropped and named in `problems`. */
export function contextMeta(item: Value): {
  status?: ContextStatus;
  verifiedAt?: string;
  problems: string[];
} {
  const problems: string[] = [];
  const meta: { status?: ContextStatus; verifiedAt?: string; problems: string[] } = { problems };
  if (item.status !== undefined) {
    if (CONTEXT_STATUSES.includes(item.status as ContextStatus))
      meta.status = item.status as ContextStatus;
    else problems.push(`${text(item.id)}: status "${String(item.status)}" ignored`);
  }
  if (item.verified_at !== undefined) {
    const date = isoDate(item.verified_at);
    if (date) meta.verifiedAt = date;
    else problems.push(`${text(item.id)}: verified_at "${String(item.verified_at)}" ignored`);
  }
  return meta;
}

type DocumentKey = "config" | "tree" | "definition" | "context";
interface Loaded {
  state: WorkflowState;
  paths: Record<DocumentKey, string>;
  contents: Record<DocumentKey, string>;
}

const identifier = /^[\p{L}\p{N}][\p{L}\p{N}_.:-]*$/u;

export function typeOf(state: WorkflowState, node: Value): WorkTypeDefinition {
  const type = state.types.find((candidate) => candidate.id === node.type);
  if (!type) throw new Error("Unknown work type: " + text(node.type));
  return type;
}

export function nodeOf(state: WorkflowState, id: string): Value {
  const node = state.nodes.find((candidate) => candidate.id === id);
  if (!node) throw new Error("Unknown work node: " + id);
  return node;
}

export function validateWorkflow(state: WorkflowState): void {
  state.types = parseWorkDefinitionTypes(state.definition);
  const ids = new Set<string>();
  for (const node of state.nodes) {
    const id = text(node.id);
    if (!identifier.test(id) || ids.has(id)) throw new Error("Invalid or duplicate node id: " + id);
    if (!text(node.title).trim()) throw new Error("A work node requires a title: " + id);
    if (!typeOf(state, node).states.includes(text(node.state)))
      throw new Error("Invalid work state: " + id);
    ids.add(id);
  }
  const root = nodeOf(state, state.rootId);
  if (typeOf(state, root).role !== "project" || text(root.parent))
    throw new Error("Invalid project root");
  for (const node of state.nodes) {
    if (node === root) continue;
    const parent = nodeOf(state, text(node.parent));
    if (!typeOf(state, parent).children.includes(text(node.type)))
      throw new Error("This parent does not allow the work type: " + text(node.id));
  }
  for (const relation of ["parent", "depends_on"] as const) {
    const done = new Set<string>();
    const visiting = new Set<string>();
    const visit = (id: string): void => {
      if (visiting.has(id)) throw new Error("Cyclic work relationship: " + relation);
      if (done.has(id)) return;
      visiting.add(id);
      const node = nodeOf(state, id);
      const linked =
        relation === "parent" ? [text(node.parent)].filter(Boolean) : strings(node.depends_on);
      for (const link of linked) visit(link);
      visiting.delete(id);
      done.add(id);
    };
    for (const id of ids) visit(id);
  }
  const contextIds = new Set(state.contextItems.map((item) => text(item.id)));
  for (const item of state.contextItems)
    if (text(item.owner) && !ids.has(text(item.owner)))
      throw new Error("Context owner is missing: " + text(item.id));
  for (const node of state.nodes) {
    for (const id of strings(node.affects))
      if (!ids.has(id)) throw new Error("Referenced work node is missing: " + id);
    for (const id of [...strings(node.inputs), ...strings(node.outputs)])
      if (!contextIds.has(id)) throw new Error("Referenced context is missing: " + id);
  }
  state.tree.nodes = state.nodes;
}

/**
 * A feedback view the definition declares needs its collection registered in context. A
 * hand-written `.work/` may lack it; register the conventional one in memory (saved by the next
 * write) instead of refusing to open the project. Returns what it added.
 */
export function addDeclaredCollections(state: WorkflowState): string[] {
  const added: string[] = [];
  const collections = records(state.context.collections);
  for (const id of declaredFeedbackCollections(state)) {
    if (collections.some((entry) => entry.id === id && entry.kind === "feedback")) continue;
    collections.push({
      id,
      title: "反馈原文",
      kind: "feedback",
      owner: state.rootId,
      path: `.work/${id}/index.json`,
    });
    added.push(`context.collections + ${id} (declared by a feedback view, was missing)`);
  }
  if (added.length) state.context.collections = collections;
  return added;
}

/** Removes references to nodes or context items that do not exist; returns what it dropped. */
export function dropDanglingReferences(state: WorkflowState): string[] {
  const ids = new Set(state.nodes.map((node) => text(node.id)));
  const contextIds = new Set(state.contextItems.map((item) => text(item.id)));
  const dropped: string[] = [];
  for (const node of state.nodes) {
    const prune = (key: string, known: Set<string>) => {
      const list = strings(node[key]);
      const kept = list.filter((id) => known.has(id));
      if (kept.length === list.length) return;
      for (const id of list)
        if (!known.has(id)) dropped.push(`${text(node.id)}.${key} → ${id} (missing, ignored)`);
      node[key] = kept;
    };
    prune("affects", ids);
    prune("inputs", contextIds);
    prune("outputs", contextIds);
  }
  return dropped;
}

/** The bytes at `path` right now; a file that does not exist reads as the empty string. */
export async function currentBytes(path: string): Promise<string> {
  return readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
}

/**
 * Replace a file in one rename. `expected`, when given, is the bytes the
 * caller merged from: they are compared again immediately before the rename,
 * so a writer outside this process cannot have its edit dropped by ours
 * (`FILE_CONTENT_CONFLICT`). A file that does not exist compares as `""`.
 */
export async function atomicReplace(
  path: string,
  contents: string,
  expected?: string,
): Promise<void> {
  const temporary = join(dirname(path), "." + basename(path) + "." + randomUUID() + ".tmp");
  try {
    const mode = await stat(path).then(
      (info) => info.mode,
      () => 0o644,
    );
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temporary, contents, { flag: "wx", mode });
    if (expected !== undefined && (await currentBytes(path)) !== expected)
      throw new Error("FILE_CONTENT_CONFLICT");
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Kinds `writeDocument` accepts, each with the file extensions it may carry. */
const WRITABLE_KINDS: Record<string, RegExp> = {
  document: /\.(md|markdown|txt)$/i,
  skill: /\.(md|markdown|txt)$/i,
  diagram: /\.(md|markdown|txt)$/i,
  canvas: /\.excalidraw\.json$/i,
  feedback: /\.json$/i,
};

export function writableResource(resource: ContextResource): boolean {
  return WRITABLE_KINDS[resource.kind]?.test(resource.path) ?? false;
}

/** API readers wait for the complete write batch; every mutation rereads current files. */
export class WorkflowStore {
  constructor(readonly root: string) {}

  #queue<T>(action: () => Promise<T>): Promise<T> {
    return withWorkWrite(this.root, action);
  }

  /**
   * What the last shared read compiled, and the exact file contents it came from. Readers
   * (`read`) get the same compiled state while no index file has changed; every mutation
   * compiles its own copy, because it edits the state in place.
   */
  #compiled: { key: string; feedback: readonly [string, string][]; loaded: Loaded } | undefined;

  async #load(shared = false): Promise<Loaded> {
    const load = async (path: string) =>
      (await readBoundedContextFile(this.root, path, MAX_INDEX_BYTES)).toString("utf8");
    const configText = await load(".work/project.yaml");
    const config = object(parse(configText));
    if (config.format !== "align-workflow/v1" || !text(config.id))
      throw new Error("Unsupported workflow project");
    const local = (key: string, fallback: string) => {
      const path = contextPath(this.root, ".work/" + (text(config[key]) || fallback));
      if (!path.startsWith(".work/")) throw new Error("Workflow index leaves .work");
      return path;
    };
    const paths = {
      config: ".work/project.yaml",
      tree: local("nodes", "nodes.yaml"),
      definition: local("definition", "definition.yaml"),
      context: local("context", "context.yaml"),
    };
    const [treeText, definitionText, contextText] = await Promise.all([
      load(paths.tree),
      load(paths.definition),
      load(paths.context),
    ]);
    const key = [configText, treeText, definitionText, contextText].join("\0");
    const reusable = shared ? this.#compiled : undefined;
    if (reusable && reusable.key === key) {
      const unchanged = (
        await Promise.all(
          reusable.feedback.map(async ([path, content]) => {
            try {
              return (await load(path)) === content;
            } catch {
              return false;
            }
          }),
        )
      ).every(Boolean);
      if (unchanged) return reusable.loaded;
    }
    const feedbackTexts: [string, string][] = [];
    const tree = object(parse(treeText));
    const definition = workDefinitionDocument(definitionText);
    const context = object(parse(contextText));
    const items = [...records(context.items), ...records(context.collections)];
    const diagnostics: string[] = [];
    const resources = items
      .filter((item) => text(item.path))
      .map((item): ContextResource => {
        const meta = contextMeta(item);
        diagnostics.push(...meta.problems);
        return {
          ...(meta.status ? { status: meta.status } : {}),
          ...(meta.verifiedAt ? { verifiedAt: meta.verifiedAt } : {}),
          id: text(item.id),
          title: text(item.title) || text(item.id),
          path: contextPath(this.root, text(item.path)),
          kind: text(item.kind) || "document",
          ownerId: text(item.owner) || null,
          state: text(item.state) || "reference",
          ...(typeof item.navigation === "boolean" ? { navigation: item.navigation } : {}),
          ...(object(item.preview).kind === "component"
            ? {
                preview: {
                  kind: "component" as const,
                  ...(text(object(item.preview).export)
                    ? { exportName: text(object(item.preview).export) }
                    : {}),
                },
              }
            : object(item.preview).kind === "dev-server" &&
                text(object(item.preview).cwd) &&
                text(object(item.preview).script) &&
                text(object(item.preview).host_arg) &&
                text(object(item.preview).port_arg) &&
                ["pnpm", "npm"].includes(text(object(item.preview).runner))
              ? {
                  preview: {
                    kind: "dev-server" as const,
                    cwd: text(object(item.preview).cwd),
                    script: text(object(item.preview).script),
                    runner: text(object(item.preview).runner) as "pnpm" | "npm",
                    readyPath: text(object(item.preview).ready) || "/",
                    ...(Number.isSafeInteger(object(item.preview).timeout_ms)
                      ? { timeoutMs: Number(object(item.preview).timeout_ms) }
                      : {}),
                    hostArg: text(object(item.preview).host_arg),
                    portArg: text(object(item.preview).port_arg),
                  },
                }
              : {}),
        };
      });
    const contextItems = [...items];
    for (const resource of resources.filter((item) => item.kind === "feedback")) {
      const feedbackText = await load(resource.path);
      feedbackTexts.push([resource.path, feedbackText]);
      contextItems.push(...records(object(JSON.parse(feedbackText)).items));
    }
    const contextIds = contextItems.map((item) => text(item.id));
    if (contextIds.some((id) => !id) || new Set(contextIds).size !== contextIds.length)
      throw new Error("Missing or duplicate context id");
    const state: WorkflowState = {
      config,
      tree,
      definition,
      context,
      nodes: records(tree.nodes),
      rootId: text(config.root_node) || text(config.id),
      types: [],
      resources,
      contextItems,
      diagnostics,
    };
    // A reference to work or context that no longer exists (a hand-edited or older file) must not
    // keep the whole project from opening: drop it here, say so, and the next write saves the
    // repaired file. Writes stay strict (validateWorkflow in mutate).
    diagnostics.push(...dropDanglingReferences(state));
    diagnostics.push(...addDeclaredCollections(state));
    validateWorkflow(state);
    const loaded: Loaded = {
      state,
      paths,
      contents: {
        config: configText,
        tree: treeText,
        definition: definitionText,
        context: contextText,
      },
    };
    if (shared) this.#compiled = { key, feedback: feedbackTexts, loaded };
    return loaded;
  }

  async read(): Promise<WorkflowState> {
    return this.#queue(async () => {
      try {
        return (await this.#load(true)).state;
      } catch (error) {
        throw new Error(hostText("zh").errors.workflowInvalid((error as Error).message));
      }
    });
  }
  async indexPaths(): Promise<readonly string[]> {
    return this.#queue(async () => Object.values((await this.#load()).paths));
  }

  readText(path: string): Promise<string> {
    return this.#queue(async () =>
      (await readBoundedContextFile(this.root, path, MAX_INDEX_BYTES)).toString("utf8"),
    );
  }

  writeDocument(path: string, content: string, expectedContent?: string): Promise<void> {
    return this.#queue(async () => {
      const normalized = contextPath(this.root, path);
      const { state } = await this.#load();
      const registered = state.resources.find((resource) => resource.path === normalized);
      if (!registered || !writableResource(registered))
        throw new Error(hostText("zh").errors.workflowReadOnly);
      const current = (
        await readBoundedContextFile(this.root, normalized, MAX_INDEX_BYTES)
      ).toString("utf8");
      if (expectedContent !== undefined && current !== expectedContent)
        throw new Error("FILE_CONTENT_CONFLICT");
      if (Buffer.byteLength(content) > MAX_INDEX_BYTES)
        throw new Error("Project document exceeds size limit");
      await atomicReplace(await containedContextFile(this.root, normalized), content);
    });
  }

  /**
   * A YAML document of the Host's own beside the indexed files
   * (`.work/agents.yaml`, `.work/annotations.yaml`); a file that does not
   * exist yet reads as an empty mapping.
   */
  readDocument(name: string): Promise<Value> {
    return this.#queue(() => this.#document(name));
  }

  async #document(name: string): Promise<Value> {
    const path = contextPath(this.root, join(".work", name));
    try {
      return object(
        parse((await readBoundedContextFile(this.root, path, MAX_INDEX_BYTES)).toString("utf8")),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }

  /** Read-modify-write of one such document, queued with every other write to `.work/`. */
  mutateDocument<T>(name: string, action: (document: Value) => T | Promise<T>): Promise<T> {
    return this.#queue(async () => {
      const document = await this.#document(name);
      const result = await action(document);
      const contents = stringify(document);
      if (Buffer.byteLength(contents) > MAX_INDEX_BYTES)
        throw new Error("Project index exceeds size limit");
      await atomicReplace(
        resolve(this.root, contextPath(this.root, join(".work", name))),
        contents,
      );
      return result;
    });
  }

  mutate<T>(action: (state: WorkflowState) => T | Promise<T>): Promise<T> {
    return this.#queue(async () => {
      const loaded = await this.#load();
      const keys: DocumentKey[] = ["config", "tree", "definition", "context"];
      const before = Object.fromEntries(
        keys.map((key) => [key, JSON.stringify(loaded.state[key])]),
      );
      const result = await action(loaded.state);
      validateWorkflow(loaded.state);
      const changed = keys.filter((key) => JSON.stringify(loaded.state[key]) !== before[key]);
      const originals = new Map<string, string>();
      for (const key of keys) {
        const path = await containedContextFile(this.root, loaded.paths[key]);
        if ((await readFile(path, "utf8")) !== loaded.contents[key])
          throw new Error("Project files changed; refresh before retrying");
        if (changed.includes(key)) originals.set(path, loaded.contents[key]);
      }
      const written = new Map<string, string>();
      try {
        for (const key of changed) {
          const path = await containedContextFile(this.root, loaded.paths[key]);
          const contents = stringify(loaded.state[key]);
          if (Buffer.byteLength(contents) > MAX_INDEX_BYTES)
            throw new Error("Project index exceeds size limit");
          await atomicReplace(path, contents);
          written.set(path, contents);
        }
      } catch (error) {
        for (const [path, contents] of [...written].reverse())
          if ((await readFile(path, "utf8")) === contents)
            await atomicReplace(path, originals.get(path)!);
        throw error;
      }
      return result;
    });
  }
}
