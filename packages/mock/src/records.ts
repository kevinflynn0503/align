import { assigneeKey, assigneeFromKey } from "@align/contracts";
import { MockPeople } from "./people.js";
import type {
  Annotation,
  AnnotationInput,
  Area,
  RowInput,
  Table,
  TableInput,
  TableRow,
  Task,
  TaskInput,
} from "@align/contracts";
import { hostText, nextRowId, normalizeRowValues, reshapeTable } from "@align/contracts";

import { type Bus, type MockState, nextId, now } from "./state.js";
import { RECORD_TYPES, workTable, workType } from "./work-types.js";

/**
 * The record tables (需求 / 缺陷) and the annotations pinned to file quotes, as
 * the mock keeps them. In a `.work` project a record is a work node read
 * through a table: the row's cells are the node's title, state, owner, parent
 * and goal, so a row written here becomes a node and a node saved elsewhere
 * updates its row. The definition behind the tables is mirrored into
 * `.work/definition.yaml` so the file a person opens agrees with the screen.
 */

const text = (state: MockState) => hostText(state.project?.language);

export function table(state: MockState, tableId: string): Table {
  const found = state.tables.get(tableId);
  if (!found) throw new Error(text(state).errors.unknownTable(tableId));
  return found;
}

/*
 * The definition the mock is running, written into the file slot a person opens
 * in the code browser. It is a PROJECTION of the mock's in-memory model (its
 * work types and its tables) into the `definition.yaml` format, not a
 * round-trip of a document the way the real Host writes one
 * (`workflow-store.ts` parses the project's own file, mutates it and writes the
 * whole document back with `yaml.stringify`, preserving keys it does not read).
 * Nothing parses this text back, so what it has to satisfy is that the ONE
 * parser reads it back as the definition actually running — which is what
 * `template-drift.test.ts` asserts. Each type carries its own resolved
 * `state_labels`: the mock holds words, not the shared-plus-override split, and
 * a state whose word is missing here reaches a person as its raw id.
 */
export function mirrorDefinition(state: MockState): void {
  const name = state.project?.name;
  const lines = [...(name ? [`name: ${name}`] : []), "types:"];
  for (const type of state.project?.workTypes ?? []) {
    lines.push(
      `  ${type.id}:`,
      `    label: ${type.label}`,
      `    role: ${type.role}`,
      "    states:",
    );
    for (const s of type.states) lines.push(`      - ${s}`);
    lines.push("    children:");
    for (const c of type.children) lines.push(`      - ${c}`);
    lines.push("    state_labels:");
    for (const s of type.states) lines.push(`      ${s}: ${type.stateLabels[s] ?? s}`);
  }
  lines.push("tables:");
  for (const t of state.tables.values()) {
    lines.push(
      `  ${t.id}:`,
      `    title: ${t.title}`,
      ...(t.nodeType ? [`    node_type: ${t.nodeType}`] : []),
      "    columns:",
    );
    for (const c of t.columns) {
      lines.push(`      - key: ${c.key}`, `        label: ${c.label}`, `        type: ${c.type}`);
      if (c.options) lines.push(`        options: [${c.options.join(", ")}]`);
      if (c.optionLabels) lines.push("        optionLabels: " + JSON.stringify(c.optionLabels));
      if (c.readOnly !== undefined) lines.push("        readOnly: " + String(c.readOnly));
    }
  }
  state.files.set(".work/definition.yaml", `${lines.join("\n")}\n`);
}

const recordTypeId = (state: MockState, tableId: string) =>
  state.tables.get(tableId)?.nodeType ?? RECORD_TYPES[tableId];
const recordType = (state: MockState, tableId: string) =>
  state.project?.workTypes?.find((entry) => entry.id === recordTypeId(state, tableId)) ??
  workType(recordTypeId(state, tableId));

const rootOf = (state: MockState) =>
  [...state.areas.values()].find((a) => workType(a.workType)?.role === "project")?.id ?? null;

/** The row as a node: what the tree, the canvas and the node drawer show for it. */
function nodeOfRow(state: MockState, tableId: string, row: TableRow): Area | null {
  const type = recordType(state, tableId);
  if (!type) return null;
  const current = state.areas.get(row.id);
  const parent =
    row.values.area && row.values.area !== row.id && state.areas.has(row.values.area)
      ? row.values.area
      : rootOf(state);
  return {
    id: row.id,
    title: row.values.title ?? "",
    parentId: parent,
    owner: assigneeFromKey(row.values.assignee ?? ""),
    paths: current?.paths ?? [],
    dir: current?.dir ?? "",
    summary: row.values.desc ?? "",
    docs: current?.docs ?? [],
    ...(current?.acceptance !== undefined ? { acceptance: current.acceptance } : {}),
    ...(current?.result ? { result: current.result } : {}),
    workType: type.id,
    workState: type.states.includes(row.values.status ?? "")
      ? row.values.status!
      : (current?.workState ?? type.states[0]!),
    ownerLabel: assigneeFromKey(row.values.assignee ?? "") ? "" : (row.values.assignee ?? ""),
  };
}

/** Every row of a table is a node; called after the rows changed. */
export function projectRows(state: MockState, tableId: string): void {
  for (const row of table(state, tableId).rows) {
    const node = nodeOfRow(state, tableId, row);
    if (node) state.areas.set(node.id, node);
  }
}

/** A node saved as a record type writes its row; a node of another type leaves the tables alone. */
export function recordOf(state: MockState, area: Area): void {
  const tableId = [...state.tables.keys()].find((id) => recordTypeId(state, id) === area.workType);
  if (!tableId) return;
  const current = state.tables.get(tableId);
  if (!current) return;
  const existing = current.rows.find((r) => r.id === area.id);
  const values = normalizeRowValues(current.columns, {
    ...existing?.values,
    title: area.title,
    status: area.workState ?? "",
    area: area.parentId ?? "",
    assignee: assigneeKey(area.owner) || area.ownerLabel || "",
    desc: area.summary,
  });
  const row: TableRow = { id: area.id, values, updatedAt: now() };
  const rows = existing
    ? current.rows.map((r) => (r.id === row.id ? row : r))
    : [...current.rows, row];
  state.tables.set(tableId, { ...current, rows });
}

/** A record node deleted from the tree takes its row along. */
export function removeRecord(state: MockState, bus: Bus, id: string): void {
  for (const t of state.tables.values()) {
    if (!t.rows.some((r) => r.id === id)) continue;
    state.tables.set(t.id, { ...t, rows: t.rows.filter((r) => r.id !== id) });
    bus.emit("tables", [t.id]);
  }
}

export function saveTable(state: MockState, bus: Bus, input: TableInput): Table {
  const existing = state.tables.get(input.id) ?? {
    id: input.id,
    title: input.title,
    columns: [],
    rows: [],
  };
  const next = workTable(reshapeTable(existing, input), state.project?.workTypes);
  state.tables.set(next.id, next);
  mirrorDefinition(state);
  bus.emit("tables", [next.id]);
  return next;
}

export function saveRow(state: MockState, bus: Bus, tableId: string, row: RowInput): TableRow {
  if (row.values.assignee?.startsWith("squad:")) throw new Error("WORK_ASSIGNMENT_INVALID");
  if (row.values.assignee !== undefined)
    new MockPeople(state, bus).assertAssignment(assigneeFromKey(row.values.assignee));
  const current = table(state, tableId);
  const existing = row.id ? current.rows.find((r) => r.id === row.id) : undefined;
  const values = normalizeRowValues(current.columns, { ...existing?.values, ...row.values });
  // a record's state is one of its type's own; an empty or foreign one starts at the first
  const type = recordType(state, tableId);
  const next: TableRow = {
    id: existing?.id ?? row.id ?? nextRowId(current),
    values:
      type && !type.states.includes(values.status ?? "")
        ? { ...values, status: type.states[0]! }
        : values,
    updatedAt: now(),
  };
  const rows = existing
    ? current.rows.map((r) => (r.id === next.id ? next : r))
    : [...current.rows, next];
  state.tables.set(tableId, { ...current, rows });
  const node = nodeOfRow(state, tableId, next);
  if (node) {
    state.areas.set(node.id, node);
    bus.emit("areas", [node.id]);
  }
  bus.emit("tables", [tableId]);
  return next;
}

export function deleteRow(state: MockState, bus: Bus, tableId: string, rowId: string): void {
  const current = table(state, tableId);
  const next = { ...current, rows: current.rows.filter((r) => r.id !== rowId) };
  state.tables.set(tableId, next);
  const node = state.areas.get(rowId);
  if (node && node.workType === recordTypeId(state, tableId)) {
    // work under the record moves up to where the record hung
    for (const t of state.tasks.values())
      if (t.areaId === rowId)
        state.tasks.set(t.id, { ...t, areaId: node.parentId ?? rootOf(state) ?? t.areaId });
    for (const a of state.areas.values())
      if (a.parentId === rowId) state.areas.set(a.id, { ...a, parentId: node.parentId });
    state.areas.delete(rowId);
    bus.emit("areas", [rowId]);
    bus.emit("tasks");
  }
  bus.emit("tables", [tableId]);
}

/** Turns a row into a Task once and links them; a linked row returns its Task. */
export async function rowToTask(
  state: MockState,
  bus: Bus,
  tableId: string,
  rowId: string,
  create: (input: TaskInput) => Promise<Task>,
): Promise<Task> {
  const row = table(state, tableId).rows.find((r) => r.id === rowId);
  if (!row) throw new Error(text(state).errors.unknownRow(rowId));
  const linked = row.values.task ? state.tasks.get(row.values.task) : undefined;
  if (linked) return linked;
  // the task hangs under the record itself, the way the real Host links them
  const areaId = state.areas.has(rowId)
    ? rowId
    : (state.areas.get(row.values.area ?? "")?.id ?? rootOf(state));
  if (!areaId) throw new Error(text(state).errors.createAreaFirst);
  const owner = row.values.assignee ?? "";
  const task = await create({
    title: row.values.title ?? "",
    areaId,
    ...(row.values.desc !== undefined ? { goal: row.values.desc } : {}),
    acceptance: state.areas.get(rowId)?.acceptance ?? "",
    assignee: null,
    ownerLabel: assigneeFromKey(owner) ? "" : owner,
  });
  saveRow(state, bus, tableId, { id: rowId, values: { task: task.id } });
  return task;
}

export function saveAnnotation(state: MockState, bus: Bus, input: AnnotationInput): Annotation {
  const existing = input.id ? state.annotations.get(input.id) : undefined;
  const annotation: Annotation = {
    ...input,
    id: existing?.id ?? input.id ?? nextId("ann"),
    createdAt: existing?.createdAt ?? now(),
  };
  state.annotations.set(annotation.id, annotation);
  bus.emit("annotations", [annotation.id]);
  return annotation;
}

export function deleteAnnotation(state: MockState, bus: Bus, id: string): void {
  state.annotations.delete(id);
  bus.emit("annotations", [id]);
}
