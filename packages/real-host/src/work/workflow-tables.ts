import { readAssignment, writeAssignment } from "./work-assignment.js";
import type {
  ColumnType,
  RowInput,
  Table,
  TableColumn,
  TableInput,
  TableRow,
  Task,
} from "@align/contracts";
import { defaultTables, assigneeKey, assigneeFromKey } from "@align/contracts";
import { randomUUID } from "node:crypto";

import {
  createTaskNode,
  customFields,
  deleteWorkNode,
  setCustomFields,
  taskView,
  touch,
} from "./workflow-nodes.js";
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

const legacyTableTypes: Record<string, string> = { requirements: "feature", bugs: "issue" };
const legacyRowPrefixes: Record<string, string> = { requirements: "req", bugs: "bug" };
const coreKeys = new Set(["title", "status", "area", "assignee", "desc", "source", "task"]);
const prohibitedKeys = new Set(["id", "__proto__", "prototype", "constructor", "state_label"]);
const columnTypes = new Set<ColumnType>([
  "text",
  "select",
  "status",
  "agent",
  "area",
  "date",
  "task",
]);
const cell = (value: unknown): string =>
  value === undefined || value === null
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);

export function tableDefinitions(state: WorkflowState): Value {
  if (state.definition.tables !== undefined) return object(state.definition.tables);
  // Current v1 projects could omit the two default table declarations entirely.
  return Object.fromEntries(
    Object.entries(legacyTableTypes)
      .filter(([, type]) => state.types.some((entry) => entry.id === type))
      .map(([id, node_type]) => [id, { node_type }]),
  );
}

function configOf(state: WorkflowState, id: string): Value {
  if (!Object.hasOwn(tableDefinitions(state), id)) throw new Error("Unknown workflow table: " + id);
  return object(tableDefinitions(state)[id]);
}

function typeForTable(state: WorkflowState, id: string) {
  const config = configOf(state, id);
  const type = state.types.find(
    (candidate) => candidate.id === (text(config.node_type) || legacyTableTypes[id]),
  );
  if (!type || type.role !== "work") throw new Error("Table requires a defined work type: " + id);
  return type;
}

function column(raw: Value): TableColumn {
  const key = text(raw.key);
  const type = text(raw.type) as ColumnType;
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_]*$/.test(key) || prohibitedKeys.has(key) || !columnTypes.has(type))
    throw new Error("Invalid table column: " + key);
  return {
    key,
    label: text(raw.label).trim() || key,
    type,
    ...(Array.isArray(raw.options) ? { options: strings(raw.options) } : {}),
    ...(raw.optionLabels
      ? {
          optionLabels: Object.fromEntries(
            Object.entries(object(raw.optionLabels)).map(([key, value]) => [key, text(value)]),
          ),
        }
      : {}),
    ...(typeof raw.readOnly === "boolean" ? { readOnly: raw.readOnly } : {}),
  };
}

function columnsFor(state: WorkflowState, id: string): TableColumn[] {
  const type = typeForTable(state, id);
  const config = configOf(state, id);
  const stored = records(config.columns);
  const core: TableColumn[] = [
    { key: "title", label: "标题", type: "text" },
    {
      key: "status",
      label: "状态",
      type: "select",
      options: type.states,
      optionLabels: type.stateLabels,
    },
    { key: "area", label: "所属", type: "area" },
    { key: "assignee", label: "负责人", type: "text" },
    { key: "desc", label: "描述", type: "text" },
    { key: "source", label: "来源", type: "text", readOnly: true },
    { key: "task", label: "关联任务", type: "task", readOnly: true },
  ];
  const defaults =
    defaultTables()
      .find((table) => table.id === id)
      ?.columns.filter((entry) => !coreKeys.has(entry.key)) ?? [];
  const custom = Array.isArray(config.columns)
    ? stored.filter((entry) => !coreKeys.has(text(entry.key))).map(column)
    : defaults;
  const keys = custom.map((entry) => entry.key);
  if (new Set(keys).size !== keys.length) throw new Error("Duplicate table column");
  return [
    ...core.map((entry) => ({
      ...entry,
      label: text(stored.find((item) => item.key === entry.key)?.label) || entry.label,
    })),
    ...custom,
  ];
}

export function rowView(state: WorkflowState, tableId: string, node: Value): TableRow {
  const linked = state.nodes.find(
    (candidate) => candidate.parent === node.id && typeOf(state, candidate).role === "task",
  );
  const values: Record<string, string> = {
    title: text(node.title),
    status: text(node.state),
    area: text(node.parent),
    assignee: assigneeKey(readAssignment(node)) || text(node.owner),
    desc: paragraph(node.goal),
    source: strings(node.inputs)
      .filter((id) => id.startsWith("feedback-"))
      .join(", "),
    task: linked ? text(linked.id) : "",
  };
  const fields = customFields(node);
  for (const entry of columnsFor(state, tableId))
    if (!coreKeys.has(entry.key)) values[entry.key] = cell(fields[entry.key]);
  return { id: text(node.id), values, updatedAt: text(node.updated_at) };
}

export function tableView(state: WorkflowState, id: string): Table {
  const type = typeForTable(state, id);
  return {
    id,
    nodeType: type.id,
    title: text(configOf(state, id).title) || type.label,
    columns: columnsFor(state, id),
    rows: state.nodes
      .filter((node) => node.type === type.id)
      .map((node) => rowView(state, id, node)),
  };
}

export function tableViews(state: WorkflowState): Table[] {
  return Object.keys(tableDefinitions(state)).map((id) => tableView(state, id));
}

function tableNode(state: WorkflowState, tableId: string, id: string): Value {
  const node = nodeOf(state, id);
  if (node.type !== typeForTable(state, tableId).id)
    throw new Error("This work does not belong to the table");
  return node;
}

export function saveWorkflowRow(state: WorkflowState, tableId: string, input: RowInput): TableRow {
  const type = typeForTable(state, tableId);
  let node = input.id ? state.nodes.find((candidate) => candidate.id === input.id) : undefined;
  if (node && node.type !== type.id) throw new Error("This id belongs to another kind of work");
  if (!node) {
    node = {
      id: input.id ?? (legacyRowPrefixes[tableId] ?? tableId) + "-" + randomUUID().slice(0, 8),
      type: type.id,
      title: "",
      parent: state.rootId,
      state: type.states[0],
      created_at: new Date().toISOString(),
    };
    state.nodes.push(node);
  }
  const current = rowView(state, tableId, node).values;
  const columns = columnsFor(state, tableId);
  const fields = { ...customFields(node) };
  let fieldsChanged = false;
  for (const [key, value] of Object.entries(input.values)) {
    const entry = columns.find((candidate) => candidate.key === key);
    if (!entry || typeof value !== "string")
      throw new Error("Unknown or invalid table value: " + key);
    if (entry.readOnly) {
      if (value !== current[key]) throw new Error("This column is computed: " + key);
      continue;
    }
    if (entry.type === "select" && value && entry.options && !entry.options.includes(value))
      throw new Error("Value is not an option of column: " + key);
    if (key === "title") node.title = value.trim();
    else if (key === "status") node.state = value;
    else if (key === "area") node.parent = value || state.rootId;
    else if (key === "assignee") {
      if (value === current.assignee) continue;
      if (value.startsWith("squad:")) throw new Error("WORK_ASSIGNMENT_INVALID");
      const assignment = assigneeFromKey(value);
      writeAssignment(node, assignment);
      if (assignment) delete node.owner;
      else node.owner = value;
    } else if (key === "desc") node.goal = value;
    else {
      fields[key] = value;
      fieldsChanged = true;
    }
  }
  if (fieldsChanged) setCustomFields(node, fields);
  touch(node);
  return rowView(state, tableId, node);
}

export function deleteWorkflowRow(state: WorkflowState, tableId: string, rowId: string): void {
  const node = tableNode(state, tableId, rowId);
  deleteWorkNode(state, text(node.id), false);
}

export function workflowRowToTask(state: WorkflowState, tableId: string, rowId: string): Task {
  const node = tableNode(state, tableId, rowId);
  const existing = state.nodes.find(
    (candidate) => candidate.parent === rowId && typeOf(state, candidate).role === "task",
  );
  if (existing) return taskView(state, existing);
  return createTaskNode(state, {
    title: text(node.title),
    areaId: rowId,
    ...(node.goal !== undefined ? { goal: paragraph(node.goal) } : {}),
    acceptance: paragraph(node.acceptance),
    ownerLabel: text(node.owner),
  });
}

export function saveWorkflowTable(state: WorkflowState, input: TableInput): Table {
  const previous = tableView(state, input.id);
  const keys = input.columns.map((entry) => entry.key);
  if (new Set(keys).size !== keys.length) throw new Error("Duplicate table column");
  const renames = input.renames ?? {};
  if (new Set(Object.values(renames)).size !== Object.values(renames).length)
    throw new Error("Duplicate column rename target");
  const oldCustom = previous.columns.filter((entry) => !coreKeys.has(entry.key));
  for (const [from, to] of Object.entries(renames)) {
    if (
      coreKeys.has(from) ||
      coreKeys.has(to) ||
      !oldCustom.some((entry) => entry.key === from) ||
      !keys.includes(to)
    )
      throw new Error("Cannot rename a core or unknown column");
    if (from !== to && oldCustom.some((entry) => entry.key === to) && !Object.hasOwn(renames, to))
      throw new Error("Column rename would replace existing values");
  }
  const core = previous.columns.filter((entry) => coreKeys.has(entry.key));
  for (const entry of input.columns.filter((candidate) => coreKeys.has(candidate.key))) {
    const expected = core.find((candidate) => candidate.key === entry.key)!;
    if (entry.type !== expected.type || Boolean(entry.readOnly) !== Boolean(expected.readOnly))
      throw new Error("Core column behavior cannot be changed: " + entry.key);
  }
  const custom = input.columns
    .filter((entry) => !coreKeys.has(entry.key))
    .map((entry) => column(entry as unknown as Value));
  const previousConfig = configOf(state, input.id);
  const previousColumns = records(previousConfig.columns);
  const finalColumns = [
    ...core.map((entry) => ({
      ...entry,
      label: input.columns.find((candidate) => candidate.key === entry.key)?.label || entry.label,
    })),
    ...custom,
  ].map((entry) => {
    const from = Object.entries(renames).find(([, to]) => to === entry.key)?.[0] ?? entry.key;
    const preserved = { ...previousColumns.find((candidate) => candidate.key === from) };
    for (const key of ["key", "label", "type", "options", "optionLabels", "readOnly"])
      delete preserved[key];
    return { ...preserved, ...entry };
  });
  state.definition.tables = {
    ...tableDefinitions(state),
    [input.id]: {
      ...previousConfig,
      title: input.title.trim() || previous.title,
      columns: finalColumns,
    },
  };
  const newKeys = new Set(custom.map((entry) => entry.key));
  for (const node of state.nodes.filter(
    (candidate) => candidate.type === typeForTable(state, input.id).id,
  )) {
    const original = customFields(node);
    const fields = { ...original };
    for (const old of oldCustom)
      if (!newKeys.has(old.key) || Object.hasOwn(renames, old.key)) delete fields[old.key];
    for (const [from, to] of Object.entries(renames))
      if (Object.hasOwn(original, from)) fields[to] = original[from];
    if (JSON.stringify(fields) !== JSON.stringify(original)) {
      setCustomFields(node, fields);
      touch(node);
    }
  }
  return tableView(state, input.id);
}
