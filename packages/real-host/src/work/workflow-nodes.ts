import { readAssignment, writeAssignment } from "./work-assignment.js";
import type {
  Area,
  AreaInput,
  ChannelExecutionPolicy,
  PlanningPatch,
  Project,
  ProjectPatch,
  Task,
  TaskInput,
  TaskPatch,
} from "@align/contracts";
import {
  asLanguage,
  assertPlanningPatch,
  mergePlanning,
  workStateFor,
  workStatus,
} from "@align/contracts";
import { randomUUID } from "node:crypto";
import { nodeInputRevision, workflowDependencies } from "./workflow-dependencies.js";

import {
  nodeOf,
  object,
  paragraph,
  records,
  strings,
  text,
  typeOf,
  type Value,
  type WorkflowState,
} from "./workflow-store.js";

export function projectView(state: WorkflowState, root: string): Project {
  const config = state.config;
  const provider = text(config.defaultProvider);
  const optional: Partial<Project> = {};
  for (const key of ["turnIdleTimeoutMin", "runMaxHours", "maxParallelRuns"] as const)
    if (typeof config[key] === "number") Object.assign(optional, { [key]: config[key] });
  for (const key of ["baseBranch", "skillsDir"] as const)
    if (text(config[key])) Object.assign(optional, { [key]: text(config[key]) });
  if (["ff", "merge", "squash"].includes(text(config.mergeStrategy)))
    Object.assign(optional, { mergeStrategy: config.mergeStrategy });
  if (Array.isArray(config.setup)) Object.assign(optional, { setup: strings(config.setup) });
  if (object(config.planning) && Object.keys(object(config.planning)).length)
    Object.assign(optional, { planning: object(config.planning) as PlanningPatch });
  return {
    ...optional,
    id: text(config.id),
    // `project.yaml` `title` is the project's declared name; the root node's title only mirrors it and
    // can disagree in a repository whose `.work/` was authored elsewhere.
    name: text(config.title) || text(nodeOf(state, state.rootId).title),
    repoRoot: root,
    dataMode: "workflow",
    workTypes: state.types,
    checks: strings(config.checks),
    defaultProvider: provider === "claude-code" || provider === "opencode" ? provider : "codex",
    coordinatorId: text(config.coordinatorId) || null,
    language: asLanguage(config.language),
  };
}

export function areaOf(state: WorkflowState, node: Value): string {
  let parent = nodeOf(state, text(node.parent));
  const seen = new Set<string>([text(node.id)]);
  while (typeOf(state, parent).role === "task") {
    if (seen.has(text(parent.id))) throw new Error("Cyclic task parent");
    seen.add(text(parent.id));
    parent = nodeOf(state, text(parent.parent));
  }
  return text(parent.id);
}

function readChannelPolicy(node: Value): ChannelExecutionPolicy | undefined {
  const raw = object(object(node.metadata).channelPolicy);
  const policy: {
    worktreeIsolation?: boolean;
    adversarialGate?: boolean;
    autoInjectPinnedDocs?: boolean;
  } = {};
  if (typeof raw.worktreeIsolation === "boolean") policy.worktreeIsolation = raw.worktreeIsolation;
  if (typeof raw.adversarialGate === "boolean") policy.adversarialGate = raw.adversarialGate;
  if (typeof raw.autoInjectPinnedDocs === "boolean")
    policy.autoInjectPinnedDocs = raw.autoInjectPinnedDocs;
  return Object.keys(policy).length ? policy : undefined;
}

export function areaView(state: WorkflowState, node: Value): Area {
  const docs = Array.isArray(node.docs)
    ? strings(node.docs)
    : state.resources
        .filter(
          (resource) => resource.ownerId === node.id || strings(node.inputs).includes(resource.id),
        )
        .map((resource) => resource.path);
  const policy = readChannelPolicy(node);
  return {
    id: text(node.id),
    title: text(node.title),
    parentId: text(node.parent) || null,
    owner: readAssignment(node),
    paths: strings(node.paths),
    dir: "",
    summary: text(node.goal),
    ...(paragraph(node.acceptance) ? { acceptance: paragraph(node.acceptance) } : {}),
    ...(node.result
      ? {
          result: {
            summary: text(object(node.result).summary),
            checks: records(object(node.result).checks)
              .filter((check) => text(check.name))
              .map((check) => ({ name: text(check.name), status: text(check.status) })),
          },
        }
      : {}),
    docs,
    workType: text(node.type),
    workState: text(node.state),
    ownerLabel: text(node.owner),
    dependsOn: strings(node.depends_on),
    dependencies: workflowDependencies(state, node),
    ...(policy ? { policy } : {}),
  };
}

export function taskView(state: WorkflowState, node: Value): Task {
  const parent = nodeOf(state, text(node.parent));
  return {
    id: text(node.id),
    title: text(node.title),
    ...(node.goal !== undefined ? { goal: paragraph(node.goal) } : {}),
    areaId: areaOf(state, node),
    parentId: typeOf(state, parent).role === "task" ? text(parent.id) : null,
    status: workStatus(typeOf(state, node), text(node.state)),
    assignee: readAssignment(node),
    acceptance: paragraph(node.acceptance),
    ...(node.result
      ? {
          result: {
            summary: text(object(node.result).summary),
            checks: records(object(node.result).checks)
              .filter((check) => text(check.name))
              .map((check) => ({ name: text(check.name), status: text(check.status) })),
          },
        }
      : {}),
    createdAt: text(node.created_at),
    updatedAt: text(node.updated_at),
    workType: text(node.type),
    workState: text(node.state),
    ownerLabel: text(node.owner),
    dependsOn: strings(node.depends_on),
    dependencies: workflowDependencies(state, node),
    inputRevision: nodeInputRevision(node),
  };
}

export function touch(node: Value): void {
  node.updated_at = new Date().toISOString();
}

function setParagraph(node: Value, key: string, value: string): void {
  if (paragraph(node[key]) === value) return;
  node[key] = Array.isArray(node[key]) ? value.split("\n").filter(Boolean) : value;
}

export function saveAreaNode(state: WorkflowState, input: AreaInput): Area {
  let node = state.nodes.find((candidate) => candidate.id === input.id);
  const workType =
    input.workType ?? (text(node?.type) || state.types.find((type) => type.role === "scope")?.id);
  const type = state.types.find((candidate) => candidate.id === workType);
  if (!type || type.role === "task") throw new Error("Select a non-task work type");
  if (node && typeOf(state, node).role === "task") throw new Error("This id belongs to a task");
  if (!node) {
    node = { id: input.id, created_at: new Date().toISOString() };
    state.nodes.push(node);
  }
  Object.assign(node, {
    type: type.id,
    title: input.title.trim(),
    goal: input.summary,
    paths: [...input.paths],
    docs: [...input.docs],
    state: input.workState ?? (text(node.state) || type.states[0]),
  });
  writeAssignment(node, input.owner);
  if (input.dependsOn !== undefined) node.depends_on = [...input.dependsOn];
  if (node.id === state.rootId) {
    if (input.parentId) throw new Error("The project root cannot be moved");
    state.config.title = node.title;
  } else node.parent = input.parentId ?? state.rootId;
  if (input.ownerLabel !== undefined) node.owner = input.ownerLabel;
  if (input.acceptance !== undefined)
    node.acceptance = input.acceptance
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  if (input.policy !== undefined) {
    const metadata = { ...object(node.metadata) };
    const nextPolicy = {
      ...object(metadata.channelPolicy),
      ...(typeof input.policy.worktreeIsolation === "boolean"
        ? { worktreeIsolation: input.policy.worktreeIsolation }
        : {}),
      ...(typeof input.policy.adversarialGate === "boolean"
        ? { adversarialGate: input.policy.adversarialGate }
        : {}),
      ...(typeof input.policy.autoInjectPinnedDocs === "boolean"
        ? { autoInjectPinnedDocs: input.policy.autoInjectPinnedDocs }
        : {}),
    };
    if (Object.keys(nextPolicy).length) {
      metadata.channelPolicy = nextPolicy;
      node.metadata = metadata;
    }
  }
  touch(node);
  return areaView(state, node);
}

export function createTaskNode(state: WorkflowState, input: TaskInput, fixedId?: string): Task {
  const parentId = input.parentId ?? input.areaId;
  const parent = nodeOf(state, parentId);
  const type = input.workType
    ? state.types.find((candidate) => candidate.id === input.workType)
    : state.types.find(
        (candidate) =>
          candidate.role === "task" && typeOf(state, parent).children.includes(candidate.id),
      );
  if (!type || type.role !== "task") throw new Error("This work does not allow a task type");
  const node: Value = {
    id: fixedId ?? "task-" + randomUUID().slice(0, 8),
    type: type.id,
    title: input.title.trim(),
    parent: parentId,
    state: input.workState ?? type.states[0],
    acceptance: input.acceptance ?? "",
    ...(input.goal !== undefined ? { goal: input.goal } : {}),
    created_at: new Date().toISOString(),
  };
  writeAssignment(node, input.assignee);
  if (input.dependsOn !== undefined) node.depends_on = [...input.dependsOn];
  if (input.ownerLabel !== undefined) node.owner = input.ownerLabel;
  touch(node);
  state.nodes.push(node);
  return taskView(state, node);
}

/**
 * A patch from any caller. `workState` is a word this project declares; `status`
 * is one of the five execution statuses, which the declaration this Host holds
 * turns into the state that means it — so the UI and the Engine never have to
 * know the project's words. A status the type declares no state for is refused
 * by `workStateFor` rather than written as something close to it.
 */
export function updateTaskNode(state: WorkflowState, id: string, patch: TaskPatch): Task {
  const node = nodeOf(state, id);
  const type = typeOf(state, node);
  if (type.role !== "task") throw new Error("This work node is not a task");
  if (patch.title !== undefined) node.title = patch.title.trim();
  if (patch.goal !== undefined) setParagraph(node, "goal", patch.goal);
  if (patch.workState !== undefined) node.state = patch.workState;
  else if (patch.status !== undefined)
    node.state = workStateFor(type, text(node.state), patch.status);
  writeAssignment(node, patch.assignee);
  if (patch.dependsOn !== undefined) node.depends_on = [...patch.dependsOn];
  if (patch.ownerLabel !== undefined) node.owner = patch.ownerLabel;
  if (patch.acceptance !== undefined) setParagraph(node, "acceptance", patch.acceptance);
  if (patch.parentId !== undefined)
    node.parent = patch.parentId ?? patch.areaId ?? areaOf(state, node);
  else if (patch.areaId !== undefined && patch.areaId !== areaOf(state, node))
    node.parent = patch.areaId;
  touch(node);
  return taskView(state, node);
}

export function deleteWorkNode(state: WorkflowState, id: string, task: boolean): void {
  const node = nodeOf(state, id);
  if (id === state.rootId) throw new Error("The project root cannot be deleted");
  if ((typeOf(state, node).role === "task") !== task)
    throw new Error("Wrong node deletion operation");
  if (
    state.nodes.some(
      (candidate) =>
        candidate !== node &&
        (candidate.parent === id ||
          ["depends_on", "affects", "inputs", "outputs"].some((key) =>
            strings(candidate[key]).includes(id),
          )),
    )
  )
    throw new Error("Move children or remove references before deleting this work");
  if (state.contextItems.some((item) => item.owner === id))
    throw new Error("This work still owns registered context");
  state.nodes.splice(state.nodes.indexOf(node), 1);
}

/** The node and every descendant, by `parent`. */
export function subtreeIds(state: WorkflowState, id: string): Set<string> {
  const ids = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const node of state.nodes) {
      const parent = text(node.parent);
      if (parent && ids.has(parent) && !ids.has(text(node.id))) {
        ids.add(text(node.id));
        grew = true;
      }
    }
  }
  return ids;
}

/**
 * Deletes a node with everything under it: sub-nodes, their context registrations
 * (files stay) and references to them from the work that remains.
 */
export function deleteWorkSubtree(state: WorkflowState, id: string): void {
  nodeOf(state, id);
  if (id === state.rootId) throw new Error("The project root cannot be deleted");
  const gone = subtreeIds(state, id);
  const owned = (item: Value): boolean => gone.has(text(item.owner));
  const droppedContext = new Set(state.contextItems.filter(owned).map((item) => text(item.id)));
  state.nodes = state.nodes.filter((node) => !gone.has(text(node.id)));
  state.contextItems = state.contextItems.filter((item) => !owned(item));
  state.resources = state.resources.filter((resource) => !droppedContext.has(resource.id));
  for (const key of ["items", "collections"])
    if (Array.isArray(state.context[key]))
      state.context[key] = records(state.context[key]).filter((item) => !owned(item));
  for (const node of state.nodes)
    for (const key of ["depends_on", "affects", "inputs", "outputs"]) {
      const refs = strings(node[key]);
      const kept = refs.filter((ref) => !gone.has(ref) && !droppedContext.has(ref));
      if (kept.length !== refs.length) node[key] = kept;
    }
}

export function updateWorkflowProject(
  state: WorkflowState,
  root: string,
  patch: ProjectPatch,
): Project {
  const allowed = new Set([
    "name",
    "checks",
    "defaultProvider",
    "coordinatorId",
    "language",
    "turnIdleTimeoutMin",
    "runMaxHours",
    "maxParallelRuns",
    "baseBranch",
    "mergeStrategy",
    "setup",
    "skillsDir",
    "planning",
  ]);
  for (const [key, value] of Object.entries(patch)) {
    if (!allowed.has(key)) throw new Error("Unknown project setting: " + key);
    if (value === undefined) continue;
    if (key === "coordinatorId") {
      // The front desk is an Agent id or nobody; `null` clears the key rather than storing it.
      if (value !== null && typeof value !== "string") throw new Error("Coordinator must be an id");
      if (value) state.config.coordinatorId = value;
      else delete state.config.coordinatorId;
      continue;
    }
    if (
      (key === "checks" || key === "setup") &&
      (!Array.isArray(value) || value.some((item) => typeof item !== "string"))
    )
      throw new Error("Project commands must be strings");
    if (
      ["turnIdleTimeoutMin", "runMaxHours", "maxParallelRuns"].includes(key) &&
      (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    )
      throw new Error("Invalid project limit");
    if (key === "planning") {
      // Merged one level deep, so changing one number leaves the rest of the block alone.
      state.config.planning = mergePlanning(
        object(state.config.planning) as PlanningPatch,
        assertPlanningPatch(value),
      );
      continue;
    }
    if (key === "language" && value !== "zh" && value !== "en")
      throw new Error("Unknown project language");
    if (key === "defaultProvider" && !["codex", "claude-code", "opencode"].includes(text(value)))
      throw new Error("Unknown provider");
    if (key === "mergeStrategy" && !["ff", "merge", "squash"].includes(text(value)))
      throw new Error("Unknown merge strategy");
    if (["name", "baseBranch", "skillsDir"].includes(key) && typeof value !== "string")
      throw new Error("Project value must be text");
    if (key === "name") {
      state.config.title = text(value).trim();
      const node = nodeOf(state, state.rootId);
      node.title = state.config.title;
      touch(node);
    } else state.config[key] = value;
  }
  return projectView(state, root);
}

export function customFields(node: Value): Value {
  return object(object(node.metadata).fields);
}

export function setCustomFields(node: Value, fields: Value): void {
  const metadata = node.metadata;
  const previous = object(metadata).fields;
  for (const value of [metadata, previous])
    if (
      value !== undefined &&
      value !== null &&
      (typeof value !== "object" || Array.isArray(value))
    )
      throw new Error("Existing metadata must be a mapping before editing custom fields");
  node.metadata = { ...object(metadata), fields };
}
