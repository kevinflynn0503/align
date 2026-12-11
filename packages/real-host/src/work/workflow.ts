import { sameAssignee } from "@align/contracts";
import { assigneeFromKey } from "@align/contracts";
import { ProjectPeople } from "./people.js";
import type {
  Agent,
  AgentInput,
  Annotation,
  AnnotationInput,
  Area,
  AreaInput,
  ChannelPin,
  ChannelPinInput,
  ContextHealthReport,
  ContextResource,
  Project,
  ProjectPatch,
  RowInput,
  Table,
  TableInput,
  TableRow,
  Task,
  TaskInput,
  TaskPatch,
  TreeProposal,
  Understanding,
  UnderstandingSection,
  ProjectConfiguration,
  ProjectTemplateOptions,
  SaveProjectNavigationInput,
} from "@align/contracts";
import {
  contentKey,
  onboardingFirstWorkValid,
  validContentRef,
  hostText,
  type AdoptContentInput,
  type ContentAdoption,
  type ContentRef,
  type WorkMaterials,
} from "@align/contracts";
import { withWorkWrite } from "./files/write-queue.js";
import { nodeInputRevision } from "./workflow-dependencies.js";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  contextImageReferences,
  contextPath,
  readBoundedContextFile,
  readDocumentImage,
  readRegisteredImage,
} from "./context-assets.js";
import {
  type RegisterContextInput,
  archiveContext,
  readContextHealth,
  registerContext,
  renameContext,
  unregisterContext,
} from "./context-register.js";
import { readUnderstanding, understandingFile, writeSection } from "./understanding.js";
import { initWorkflow } from "./workflow-init.js";
import {
  MAX_INDEX_BYTES,
  WorkflowStore,
  object,
  nodeOf,
  paragraph,
  records,
  strings,
  text,
  typeOf,
} from "./workflow-store.js";
import {
  areaView,
  createTaskNode,
  deleteWorkNode,
  deleteWorkSubtree,
  subtreeIds,
  projectView,
  saveAreaNode,
  taskView,
  updateTaskNode,
  updateWorkflowProject,
} from "./workflow-nodes.js";
import {
  AGENTS_FILE,
  ANNOTATIONS_FILE,
  agentsOf,
  annotationsOf,
  deleteAnnotationRecord,
  saveAgentRecord,
  saveAnnotationRecord,
} from "./workflow-records.js";
import {
  PINS_FILE,
  channelPinsOf,
  removeChannelPinRecord,
  saveChannelPinRecord,
} from "./channel-pins.js";
import {
  deleteWorkflowRow,
  saveWorkflowRow,
  saveWorkflowTable,
  tableViews,
  workflowRowToTask,
} from "./workflow-tables.js";
import { readProjectConfiguration, updateProjectNavigation } from "./project-configuration.js";

/** Everything a project keeps under `.work/`: the tree, its registry, agents, annotations, understanding. */
export class WorkflowFiles {
  readonly #store: WorkflowStore;
  constructor(readonly root: string) {
    this.#store = new WorkflowStore(root);
  }

  static async exists(root: string): Promise<boolean> {
    return lstat(join(root, ".work", "project.yaml")).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return false;
        throw error;
      },
    );
  }

  /** Writes the `.work/` a repository without one starts from (see `workflow-init.ts`). */
  static async init(root: string, options?: ProjectTemplateOptions): Promise<WorkflowFiles> {
    await initWorkflow(root, options);
    return new WorkflowFiles(root);
  }

  async readProject(): Promise<Project> {
    return projectView(await this.#store.read(), this.root);
  }
  async projectConfiguration(): Promise<ProjectConfiguration> {
    return readProjectConfiguration(await this.#store.read());
  }
  saveProjectNavigation(input: SaveProjectNavigationInput): Promise<ProjectConfiguration> {
    return this.#store.mutate((state) => updateProjectNavigation(state, input));
  }
  /**
   * These records have one live owner; an execution checkout must not merge its old copies.
   *
   * Admission rule: a path belongs here when only the Host (or a person through the
   * Host) writes it. Registered design Markdown under `.work/project` and
   * `.work/modules` stays out — a Run may legitimately deliver a design edit as its
   * candidate. `canvas` is a person's Excalidraw drawing and
   * `feedback-proposal-generations` is Host-written immutable evidence; a
   * worktree's stale copy of either must never merge back over the live one.
   */
  async gitManagedPaths(): Promise<readonly string[]> {
    return [
      ...(await this.#store.indexPaths()),
      `.work/${AGENTS_FILE}`,
      ".work/squads.yaml", // Protect retired records from stale execution-checkout merges.
      ".work/people.yaml",
      `.work/${ANNOTATIONS_FILE}`,
      `.work/${PINS_FILE}`,
      ".work/conclusions.yaml",
      ".work/design-comparisons.yaml",
      ...[
        "understanding",
        "decisions",
        "notes",
        "assets",
        "conversations",
        "results",
        "versions",
        "feedback",
        "feedback-proposal-generations",
        "canvas",
      ].map((dir) => `.work/${dir}`),
      ".work/space.json",
    ];
  }
  async contextResources(): Promise<readonly ContextResource[]> {
    return (await this.#store.read()).resources;
  }
  registerContext(input: RegisterContextInput): Promise<ContextResource> {
    return registerContext(this.#store, input);
  }
  archiveContext(ref: { id?: string; path?: string }): Promise<ContextResource> {
    return archiveContext(this.#store, ref);
  }
  contextHealth(): Promise<ContextHealthReport> {
    return readContextHealth(this.#store);
  }
  /** Annotations on the documents this node owns (the project's when `areaId` is null). */
  async annotationsOwnedBy(areaId: string | null): Promise<Annotation[]> {
    const state = await this.#store.read();
    const owner = areaId ?? state.rootId;
    const paths = new Set(state.resources.filter((r) => r.ownerId === owner).map((r) => r.path));
    return (await this.readAnnotations()).filter((a) => paths.has(a.path));
  }
  async readAreas(): Promise<readonly Area[]> {
    const state = await this.#store.read();
    return state.nodes
      .filter((node) => typeOf(state, node).role !== "task")
      .map((node) => areaView(state, node));
  }
  async readTasks(): Promise<Task[]> {
    const state = await this.#store.read();
    return state.nodes
      .filter((node) => typeOf(state, node).role === "task")
      .map((node) => taskView(state, node));
  }
  async readTables(): Promise<readonly Table[]> {
    return tableViews(await this.#store.read());
  }
  async contentWork(id: string) {
    const state = await this.#store.read();
    const node = nodeOf(state, id);
    const docs = state.resources
      .filter((r) => r.ownerId === id || strings(node.inputs).includes(r.id))
      .map((r) => r.path);
    return {
      id,
      title: text(node.title),
      body: paragraph(node.goal),
      acceptance: paragraph(node.acceptance),
      docs: Array.isArray(node.docs) ? strings(node.docs) : docs,
    };
  }
  async workMaterials(id: string): Promise<WorkMaterials> {
    const state = await this.#store.read();
    const node = nodeOf(state, id);
    const adoptions = contentAdoptions(object(node.metadata).content_adoptions);
    const refs: ContentRef[] = state.resources
      .filter(
        (r) =>
          r.kind !== "feedback" &&
          (r.ownerId === id ||
            strings(node.inputs).includes(r.id) ||
            strings(node.docs).includes(r.path)),
      )
      .map((r) => ({ kind: "context", id: r.id }));
    for (const input of strings(node.inputs))
      if (state.nodes.some((n) => n.id === input)) refs.push({ kind: "work", id: input });
    refs.push(...adoptions.map((a) => a.ref));
    return {
      workId: id,
      revision: nodeInputRevision(node),
      refs: [...new Map(refs.map((ref) => [contentKey(ref), ref])).values()],
      adoptions,
    };
  }
  adoptContent(input: AdoptContentInput & { title: string }): Promise<ContentAdoption> {
    if (
      !/^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId) ||
      !validContentRef(input.ref) ||
      !/^[a-f0-9]{64}$/.test(input.revision)
    )
      throw new Error("Invalid adoption request");
    return this.#store.mutate((state) => {
      const node = nodeOf(state, input.workId);
      const metadata = object(node.metadata);
      const prior = contentAdoptions(metadata.content_adoptions);
      const duplicate = prior.find((a) => a.id === input.requestId);
      if (duplicate) {
        if (
          duplicate.revision !== input.revision ||
          contentKey(duplicate.ref) !== contentKey(input.ref)
        )
          throw new Error("ADOPTION_REQUEST_CONFLICT");
        return duplicate;
      }
      if (nodeInputRevision(node) !== input.expectedWorkRevision)
        throw new Error("WORK_CONTENT_CONFLICT");
      const adoption: ContentAdoption = {
        id: input.requestId,
        ref: input.ref,
        revision: input.revision,
        title: input.title,
        adoptedAt: new Date().toISOString(),
      };
      node.metadata = { ...metadata, content_adoptions: [...prior, adoption] };
      node.updated_at = adoption.adoptedAt;
      return adoption;
    });
  }
  async contextAssetPath(id: string): Promise<string> {
    const paths: string[] = [];
    for (const resource of await this.contextResources()) {
      if (resource.kind !== "feedback") continue;
      const index = object(JSON.parse(await this.readFile(resource.path)));
      for (const asset of records(index.assets))
        if (asset.id === id && text(asset.path)) paths.push(text(asset.path));
    }
    if (paths.length !== 1) throw new Error("Source image is missing or has duplicate identities");
    return paths[0]!;
  }
  readFile(path: string): Promise<string> {
    return this.#store.readText(path);
  }
  writeDocument(path: string, content: string, expectedContent?: string): Promise<void> {
    return this.#store.writeDocument(path, content, expectedContent);
  }

  async saveArea(input: AreaInput): Promise<Area> {
    for (const path of input.docs) contextPath(this.root, path);
    return withWorkWrite(this.root, async () => {
      await this.#requireAssignment(input.owner);
      return this.#store.mutate((state) => saveAreaNode(state, input));
    });
  }
  async createTask(input: TaskInput): Promise<Task> {
    await this.#requireAssignment(input.assignee);
    return this.#store.mutate((state) => createTaskNode(state, input));
  }
  /** Internal idempotent creation for multi-step adoptions that may resume after a crash. */
  async ensureTask(id: string, input: TaskInput): Promise<Task> {
    await this.#requireAssignment(input.assignee);
    return this.#store.mutate((state) => {
      const existing = state.nodes.find((node) => node.id === id);
      // The deterministic id belongs to an immutable adoption intent. A person may
      // edit or move the created task before a retry; recovery must not overwrite it.
      if (existing) {
        if (typeOf(state, existing).role !== "task")
          throw new Error("SELECTION_ADOPTION_REQUEST_CONFLICT");
        return taskView(state, existing);
      }
      return createTaskNode(state, input, id);
    });
  }
  /** Commit the first owner/task graph once; a durable marker makes post-commit receipt retries safe. */
  async acceptFirstWork(
    requestId: string,
    proposal: TreeProposal,
  ): Promise<{ areaIds: string[]; taskIds: string[] }> {
    // Normalize exactly the fields this operation writes, so harmless object-key order changes
    // do not turn a retry into a different adoption. The request never borrows a pre-existing owner.
    const normalized: TreeProposal = {
      areas: proposal.areas.map(({ id, title, parentId, owner, paths, summary, docs }) => ({
        id,
        title,
        parentId,
        owner: owner ? { kind: owner.kind, id: owner.id } : null,
        paths: [...paths],
        summary,
        docs: [...docs],
      })),
      tasks: proposal.tasks.map(({ id, title, areaId, parentId, acceptance }) => ({
        id,
        title,
        areaId,
        parentId: parentId ?? null,
        acceptance,
      })),
    };
    const candidate = normalized.tasks[0];
    if (!candidate) throw new Error("ONBOARDING_FIRST_WORK_INVALID");
    const revision = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
    const taskId = `proposal-${createHash("sha256").update(`${requestId}\0${candidate.id}`).digest("hex").slice(0, 24)}`;
    const areaIds = normalized.areas.map((area) => area.id);
    return withWorkWrite(this.root, async () => {
      return this.#store.mutate(async (state) => {
        const prior = state.nodes.find((node) => node.id === taskId);
        if (prior) {
          const receipt = object(object(prior.metadata).onboarding_acceptance);
          if (
            typeOf(state, prior).role !== "task" ||
            receipt.requestId !== requestId ||
            receipt.revision !== revision
          )
            throw new Error("ONBOARDING_ACCEPTANCE_CONFLICT");
          for (const id of areaIds)
            if (typeOf(state, nodeOf(state, id)).role === "task")
              throw new Error("ONBOARDING_ACCEPTANCE_CONFLICT");
          // A person may already have edited the committed work. Recover its identity without
          // replaying the old proposal over that edit; the Host re-reads the current objects.
          return { areaIds, taskIds: [taskId] };
        }
        for (const area of normalized.areas) {
          for (const path of area.docs) contextPath(this.root, path);
          await this.#requireAssignment(area.owner);
        }
        const owners = state.nodes
          .filter((node) => typeOf(state, node).role !== "task")
          .map((node) => ({ id: text(node.id) }));
        if (!onboardingFirstWorkValid(normalized, owners))
          throw new Error("ONBOARDING_FIRST_WORK_INVALID");
        for (const area of normalized.areas) saveAreaNode(state, area);
        const task = createTaskNode(state, { ...candidate, assignee: null }, taskId);
        if (task.areaId !== candidate.areaId) throw new Error("ONBOARDING_FIRST_WORK_INVALID");
        const node = nodeOf(state, taskId);
        node.metadata = {
          ...object(node.metadata),
          onboarding_acceptance: { requestId, revision },
        };
        // WorkflowStore validates the complete resulting graph before one atomic nodes-file write.
        return { areaIds, taskIds: [taskId] };
      });
    });
  }

  async updateTask(id: string, patch: TaskPatch): Promise<Task> {
    await this.#requireAssignment(patch.assignee);
    return this.#store.mutate((state) => updateTaskNode(state, id, patch));
  }
  deleteTask(id: string, options?: { readonly withContents?: boolean }): Promise<void> {
    return this.#store.mutate((state) =>
      options?.withContents ? deleteWorkSubtree(state, id) : deleteWorkNode(state, id, true),
    );
  }
  deleteArea(id: string, options?: { readonly withContents?: boolean }): Promise<void> {
    return this.#store.mutate((state) =>
      options?.withContents ? deleteWorkSubtree(state, id) : deleteWorkNode(state, id, false),
    );
  }
  /** Ids of a node and everything under it. */
  async subtreeIds(id: string): Promise<ReadonlySet<string>> {
    return subtreeIds(await this.#store.read(), id);
  }
  saveRow(tableId: string, input: RowInput): Promise<TableRow> {
    return withWorkWrite(this.root, async () => {
      if (input.values.assignee !== undefined) {
        const current = input.id
          ? (await this.readTables())
              .find((table) => table.id === tableId)
              ?.rows.find((row) => row.id === input.id)
          : undefined;
        if (input.values.assignee !== current?.values.assignee)
          await this.#requireAssignment(assigneeFromKey(input.values.assignee));
      }
      return this.#store.mutate((state) => saveWorkflowRow(state, tableId, input));
    });
  }
  deleteRow(tableId: string, id: string): Promise<void> {
    return this.#store.mutate((state) => deleteWorkflowRow(state, tableId, id));
  }
  rowToTask(tableId: string, id: string): Promise<Task> {
    return this.#store.mutate((state) => workflowRowToTask(state, tableId, id));
  }
  saveTable(input: TableInput): Promise<Table> {
    return this.#store.mutate((state) => saveWorkflowTable(state, input));
  }
  async updateProject(patch: ProjectPatch): Promise<Project> {
    await this.#requireAgent(patch.coordinatorId);
    return this.#store.mutate((state) => updateWorkflowProject(state, this.root, patch));
  }

  /** An Agent named on a node or as the front desk has to be one the project defines. */
  async #requireAgent(agentId: string | null | undefined): Promise<void> {
    if (!agentId) return;
    if (!(await this.readAgents()).some((agent) => agent.id === agentId))
      throw new Error(hostText("zh").errors.unknownAgent(agentId));
  }

  #requireAssignment(
    value: import("@align/contracts").WorkAssignee | null | undefined,
  ): Promise<void> {
    return new ProjectPeople(this.root, () => this.readAgents()).assertAssignment(value);
  }

  // ── agents (.work/agents.yaml) ───────────────────────────────────────
  async readAgents(): Promise<Agent[]> {
    return agentsOf(await this.#store.readDocument(AGENTS_FILE));
  }
  saveAgent(input: AgentInput): Promise<Agent> {
    return this.#store.mutateDocument(AGENTS_FILE, (document) => saveAgentRecord(document, input));
  }

  // ── annotations (.work/annotations.yaml) ─────────────────────────────
  async readAnnotations(): Promise<Annotation[]> {
    return annotationsOf(await this.#store.readDocument(ANNOTATIONS_FILE));
  }
  saveAnnotation(input: AnnotationInput): Promise<Annotation> {
    contextPath(this.root, input.path);
    return this.#store.mutateDocument(ANNOTATIONS_FILE, (document) =>
      saveAnnotationRecord(document, input),
    );
  }
  deleteAnnotation(id: string): Promise<void> {
    return this.#store.mutateDocument(ANNOTATIONS_FILE, (document) =>
      deleteAnnotationRecord(document, id),
    );
  }

  // ── channel pins (.work/pins.yaml) ───────────────────────────────────
  async readChannelPins(channelId?: string): Promise<ChannelPin[]> {
    return channelPinsOf(await this.#store.readDocument(PINS_FILE), channelId);
  }
  saveChannelPin(input: ChannelPinInput): Promise<ChannelPin> {
    return this.#store.mutateDocument(PINS_FILE, (document) =>
      saveChannelPinRecord(document, input),
    );
  }
  removeChannelPin(pinId: string): Promise<void> {
    return this.#store.mutateDocument(PINS_FILE, (document) =>
      removeChannelPinRecord(document, pinId),
    );
  }

  // ── 共同理解 (.work/understanding/<id|project>.md) ─────────────────────
  async understanding(areaId: string | null): Promise<Understanding> {
    return readUnderstanding(await this.#understandingFile(areaId), areaId);
  }
  async updateUnderstanding(
    areaId: string | null,
    section: UnderstandingSection,
    body: string,
    source: "human" | "agent",
  ): Promise<Understanding> {
    // One queued operation: the area check reads the same `.work/` the write
    // then rewrites, so nothing may delete the area in between.
    return withWorkWrite(this.root, async () =>
      writeSection(this.root, await this.#understandingFile(areaId), areaId, section, body, source),
    );
  }
  async #understandingFile(areaId: string | null): Promise<string> {
    if (areaId !== null && !(await this.readAreas()).some((area) => area.id === areaId))
      throw new Error(hostText("zh").errors.unknownArea(areaId));
    return understandingFile(this.root, areaId);
  }

  // ── canvases (.work/canvas/<slug>.excalidraw.json) ───────────────────
  /**
   * An empty Excalidraw file, registered as a `canvas` resource owned by
   * `owner` (the project when absent). The file is written first; if the
   * registration is refused it is taken back, so no orphan canvas remains.
   */
  async createCanvas(input: { title: string; owner?: string }): Promise<ContextResource> {
    const title = input.title.trim();
    if (!title) throw new Error("A canvas requires a title");
    let written: string | null = null;
    try {
      return await this.#store.mutate(async (state) => {
        const owner = input.owner || state.rootId;
        if (!state.nodes.some((node) => node.id === owner))
          throw new Error(hostText("zh").errors.unknownArea(owner));
        const taken = new Set([
          ...state.contextItems.map((item) => text(item.id)),
          ...state.resources.map((resource) => resource.path),
        ]);
        const slug = canvasSlug(
          title,
          (candidate) =>
            taken.has(`canvas-${candidate}`) ||
            taken.has(canvasFile(candidate)) ||
            existsSync(join(this.root, canvasFile(candidate))),
        );
        const path = canvasFile(slug);
        await mkdir(join(this.root, ".work", "canvas"), { recursive: true });
        await writeFile(join(this.root, path), `${JSON.stringify(EMPTY_CANVAS)}\n`, { flag: "wx" });
        written = join(this.root, path);
        const item = { id: `canvas-${slug}`, title, owner, kind: "canvas", state: "draft", path };
        state.context.items = [...records(state.context.items), item];
        state.contextItems.push(item);
        const resource: ContextResource = {
          id: item.id,
          title,
          path,
          kind: "canvas",
          ownerId: owner,
          state: "draft",
        };
        state.resources.push(resource);
        return resource;
      });
    } catch (error) {
      if (written) await rm(written, { force: true });
      throw error;
    }
  }

  async #canvas(id: string): Promise<ContextResource> {
    const resource = (await this.#store.read()).resources.find((entry) => entry.id === id);
    if (!resource || resource.kind !== "canvas") throw new Error(`Unknown canvas: ${id}`);
    return resource;
  }
  async renameCanvas(id: string, title: string): Promise<ContextResource> {
    await this.#canvas(id);
    return renameContext(this.#store, id, title);
  }
  /** The registration goes first; the drawing file is removed only once that is written. */
  async deleteCanvas(id: string): Promise<void> {
    const canvas = await this.#canvas(id);
    await unregisterContext(this.#store, id);
    if (canvas.path.startsWith(".work/canvas/"))
      await rm(join(this.root, canvas.path), { force: true });
  }
  /** Drops the registration of any context resource; the file stays on disk. */
  async unregisterContext(id: string): Promise<void> {
    await unregisterContext(this.#store, id);
  }

  // ── context for a Run ────────────────────────────────────────────────
  /** Registered resources, node documents, and channel-pinned docs: the only files a Run is fed as context. */
  async #contextPaths(): Promise<Set<string>> {
    const state = await this.#store.read();
    const pins = await this.readChannelPins().catch(() => []);
    return new Set([
      ...state.resources.map((resource) => resource.path),
      ...state.nodes.flatMap((node) => strings(node.docs)),
      ...pins.filter((pin) => pin.kind === "doc").map((pin) => pin.target),
    ]);
  }

  /** Of `paths`, the ones that are not registered readable files any more. */
  async missing(paths: readonly string[]): Promise<string[]> {
    const allowed = await this.#contextPaths();
    const out: string[] = [];
    for (const path of paths) if (!(await this.#readable(allowed, path))) out.push(path);
    return out;
  }

  /** Contents of the registered context files that exist and say something, in the given order. */
  async readContext(paths: readonly string[]): Promise<{ path: string; content: string }[]> {
    const allowed = await this.#contextPaths();
    const out: { path: string; content: string }[] = [];
    for (const path of paths) {
      if (!(await this.#readable(allowed, path))) continue;
      const content = await readBoundedContextFile(this.root, path, MAX_INDEX_BYTES)
        .then((bytes) => bytes.toString("utf8"))
        .catch(() => "");
      if (content.trim()) out.push({ path, content });
    }
    return out;
  }

  async #readable(allowed: Set<string>, path: string): Promise<boolean> {
    let normalized: string;
    try {
      normalized = contextPath(this.root, path);
    } catch {
      return false;
    }
    if (!allowed.has(normalized)) return false;
    return lstat(join(this.root, normalized)).then(
      (info) => info.isFile(),
      () => false,
    );
  }

  async readContextAsset(path: string): Promise<string> {
    try {
      const normalized = contextPath(this.root, path);
      const resources = await this.contextResources();
      const collections = resources.filter((resource) => resource.kind === "feedback");
      for (const collection of collections) {
        const index = object(JSON.parse(await this.readFile(collection.path)));
        const matches = records(index.assets).filter(
          (asset) => text(asset.path) && contextPath(this.root, text(asset.path)) === normalized,
        );
        if (!matches.length) continue;
        if (matches.length !== 1) throw new Error("duplicate image registration");
        const asset = matches[0]!;
        return await readRegisteredImage(this.root, {
          path: normalized,
          mime_type: text(asset.mime_type),
          sha256: text(asset.sha256),
          ...(typeof asset.size === "number" ? { size: asset.size } : {}),
        });
      }
      for (const resource of resources) {
        if (!/\.(?:md|markdown)$/i.test(resource.path)) continue;
        const markdown = await this.readFile(resource.path).catch(() => "");
        if (contextImageReferences(this.root, resource.path, markdown).has(normalized))
          return await readDocumentImage(this.root, normalized);
      }
      throw new Error("image is not registered or referenced by a context document");
    } catch (error) {
      throw new Error(hostText("zh").errors.contextAssetUnavailable((error as Error).message));
    }
  }
}

function contentAdoptions(value: unknown): ContentAdoption[] {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.some(
      (a) =>
        !a ||
        !validContentRef(a.ref) ||
        typeof a.id !== "string" ||
        !/^[a-f0-9]{64}$/.test(a.revision) ||
        typeof a.title !== "string" ||
        typeof a.adoptedAt !== "string",
    )
  )
    throw new Error("Invalid adopted content record");
  return value;
}

const EMPTY_CANVAS = {
  type: "excalidraw",
  version: 2,
  source: "align",
  elements: [],
  appState: {},
  files: {},
};

const canvasFile = (slug: string) => `.work/canvas/${slug}.excalidraw.json`;

/** `title` as a file name stem, numbered when a canvas of that name exists. */
function canvasSlug(title: string, taken: (slug: string) => boolean): string {
  const base =
    title
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "canvas";
  let slug = base;
  for (let n = 2; taken(slug); n++) slug = `${base}-${n}`;
  return slug;
}
