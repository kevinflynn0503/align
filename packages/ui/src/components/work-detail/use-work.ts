import type { WorkAssignee } from "@align/contracts";
import { useMemo, useRef } from "react";

import {
  type Agent,
  type Item,
  type ItemTable,
  STATUS,
  type Task,
  type TaskStatus,
  type Tone,
  type TreeNode,
} from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { canContain, useStore, workStateLabel, workType } from "../../store.js";
import { workIsClosed, workIsRunning } from "../../store/work-types.js";
import { stateTone } from "../pickers/marks.js";
import type { Owner } from "../pickers/owner-picker.js";
import type { ParentChoice } from "../pickers/parent-picker.js";
import type { StateChoice } from "../pickers/status-picker.js";

/*
 * One detail for every piece of work. A task and a node are stored apart and
 * written back through different Host commands, but a person opens them the
 * same way and reads the same things: a title, where it hangs, who owns it,
 * where it stands, its body, what hangs under it. This adapter is the one
 * place that knows which is which; the detail's components only see `Work`.
 */

export type WorkKind = "task" | "node";

export interface WorkCrumb {
  id: string;
  kind: WorkKind;
  title: string;
}

export interface WorkChild {
  id: string;
  kind: WorkKind;
  title: string;
  stateLabel: string;
  tone: Tone;
  live: boolean;
  done: boolean;
  owner: Agent | undefined;
  updated: string | undefined;
}

export interface WorkField {
  key: string;
  label: string;
  type: "select" | "text" | "date";
  options: readonly string[];
  optionLabels: Readonly<Record<string, string>> | undefined;
  value: string;
  readOnly: boolean;
}

export interface Work {
  kind: WorkKind;
  id: string;
  title: string;
  /** Ancestors, root first; the last one is the immediate parent. */
  crumbs: WorkCrumb[];
  parentId: string | null;
  type: { id: string | undefined; label: string };
  typeChoices: StateChoice[];
  state: {
    value: string | undefined;
    label: string | undefined;
    tone: Tone;
    live: boolean;
    choices: StateChoice[];
  };
  owner: {
    assignment: WorkAssignee | null;
    agent: Agent | undefined;
    label: string;
    inherited: Agent | undefined;
    inheritedAssignment?: WorkAssignee | null | undefined;
  };
  body: string;
  acceptance: string;
  children: WorkChild[];
  fields: WorkField[];
  parentChoices: ParentChoice[];
  created: string | undefined;
  creator: string | undefined;
  updated: string | undefined;
  paths: string[];
  task: Task | undefined;
  node: TreeNode | undefined;
  /** The record this work is a row of, when a table has it. */
  record: { table: ItemTable; row: Item } | undefined;
}

export interface WorkActions {
  setTitle(title: string): void;
  /** Resolves to whether the Host took it. */
  saveBody(body: string): Promise<boolean>;
  /** The body as the store has it now, for spotting a competing edit. */
  latestBody(): string | undefined;
  setAcceptance(text: string): void;
  setState(state: string): void;
  setOwner(owner: Owner): void;
  setParent(id: string): void;
  setType(id: string): void;
  setField(key: string, value: string): void;
}

const TASK_STATES: StateChoice[] = (Object.keys(STATUS) as TaskStatus[]).map((value) => ({
  value,
  label: msg(STATUS[value].label),
}));

/** Standard columns are shown as properties of their own, not as table fields. */
const STANDARD_COLUMNS = new Set(["title", "status", "area", "assignee", "desc", "source", "task"]);

export function useWork(kind: WorkKind, id: string): { work: Work; actions: WorkActions } | null {
  const s = useStore();
  const scopeRef = useRef({ root: s.project?.repoRoot, current: s });
  if (scopeRef.current.root !== s.project?.repoRoot)
    scopeRef.current = { root: s.project?.repoRoot, current: s };
  const scope = scopeRef.current;
  scope.current = s;
  const task = kind === "task" ? s.helpers.taskById(id) : undefined;
  const node = kind === "node" ? s.helpers.nodeById(id) : undefined;
  const types = s.project?.workTypes;
  const { nodes, tasks, tables } = s;

  return useMemo(() => {
    if (!task && !node) return null;
    const agentById = (agentId: string | WorkAssignee | null | undefined) =>
      s.helpers.agentById(agentId);
    const nodePath = s.helpers.nodePath;
    const nodeById = s.helpers.nodeById;
    const taskById = s.helpers.taskById;

    const crumbsOfNode = (nodeId: string | null): WorkCrumb[] => {
      const crumbs: WorkCrumb[] = [];
      const seen = new Set<string>();
      let current = nodeId ? nodeById(nodeId) : undefined;
      while (current && !seen.has(current.id)) {
        seen.add(current.id);
        crumbs.unshift({ id: current.id, kind: "node", title: current.title });
        current = current.parent ? nodeById(current.parent) : undefined;
      }
      return crumbs;
    };
    const childOfTask = (t: Task): WorkChild => ({
      id: t.id,
      kind: "task",
      title: t.title,
      stateLabel: workStateLabel(types, t) ?? msg(STATUS[t.status].label),
      tone: t.workState ? stateTone(t.workState) : STATUS[t.status].tone,
      live: t.status === "running",
      done: workIsClosed(types, t),
      owner: s.helpers.ownerOf(t).agent,
      updated: t.updated,
    });
    const childOfNode = (n: TreeNode): WorkChild => ({
      id: n.id,
      kind: "node",
      title: n.title,
      stateLabel: workStateLabel(types, n) ?? "",
      tone: stateTone(n.workState),
      live: workIsRunning(types, n),
      done: workIsClosed(types, n),
      owner: agentById(n.owner),
      updated: undefined,
    });
    const recordOf = (rowId: string | undefined) => {
      if (!rowId) return undefined;
      for (const table of tables) {
        const row = table.rows.find((r) => r.id === rowId);
        if (row) return { table, row };
      }
      return undefined;
    };
    const fieldsOf = (record: Work["record"]): WorkField[] =>
      record?.table.columns.flatMap((column) => {
        if (STANDARD_COLUMNS.has(column.key)) return [];
        if (column.type !== "select" && column.type !== "text" && column.type !== "date") return [];
        return [
          {
            key: column.key,
            label: column.label,
            type: column.type,
            options: column.options ?? [],
            optionLabels: column.optionLabels,
            value: record.row.values[column.key] ?? "",
            readOnly: Boolean(column.readOnly),
          },
        ];
      }) ?? [];
    const depthOfNode = (nodeId: string) => Math.max(0, nodePath(nodeId).length - 1);
    const kindLabel = (typeId: string | undefined) => workType(types, typeId)?.label;

    if (task) {
      const t = task;
      const definition = workType(types, t.workType);
      const parentTasks: WorkCrumb[] = [];
      let up = t.parent ? taskById(t.parent) : undefined;
      const seen = new Set<string>();
      while (up && !seen.has(up.id)) {
        seen.add(up.id);
        parentTasks.unshift({ id: up.id, kind: "task", title: up.title });
        up = up.parent ? taskById(up.parent) : undefined;
      }
      const crumbs = [...crumbsOfNode(t.node), ...parentTasks];
      const worked = definition && t.workState !== undefined;
      const stateChoices: StateChoice[] = worked
        ? definition.states.map((value) => ({
            value,
            label: definition.stateLabels[value] ?? value,
          }))
        : TASK_STATES;
      const stateValue = worked ? t.workState : t.status;
      const agent = agentById(t.assignee);
      const inherited = !agent && !t.ownerLabel ? s.helpers.ownerOf(t).agent : undefined;
      const record = recordOf(t.fromRecord?.id);
      // a subtask cannot move under its own descendants
      const below = new Set<string>();
      const walk = (parentId: string) =>
        tasks.filter((x) => x.parent === parentId).forEach((x) => (below.add(x.id), walk(x.id)));
      walk(t.id);
      const parentChoices: ParentChoice[] = [
        ...nodes
          .filter((n) => !types || canContain(types, n.workType, t.workType))
          .map((n) => ({
            id: n.id,
            title: n.title,
            depth: depthOfNode(n.id),
            kind: kindLabel(n.workType),
          })),
        ...tasks
          .filter(
            (x) =>
              x.id !== t.id &&
              !below.has(x.id) &&
              (!types || canContain(types, x.workType, t.workType)),
          )
          .map((x) => ({
            id: x.id,
            title: x.title,
            depth: depthOfNode(x.node) + 1,
            kind: kindLabel(x.workType) ?? msg("任务"),
          })),
      ];
      const work: Work = {
        kind: "task",
        id: t.id,
        title: t.title,
        crumbs,
        parentId: t.parent ?? t.node,
        type: { id: t.workType, label: definition?.label ?? msg("任务") },
        typeChoices: [],
        state: {
          value: stateValue,
          label: worked ? workStateLabel(types, t) : msg(STATUS[t.status].label),
          tone: worked ? stateTone(t.workState) : STATUS[t.status].tone,
          live: t.status === "running",
          choices: stateChoices,
        },
        owner: {
          assignment: t.assignee,
          agent,
          label: t.ownerLabel ?? "",
          inherited,
          inheritedAssignment: t.assignee ? undefined : s.helpers.ownerOf(t).assignment,
        },
        body: t.goal ?? "",
        acceptance: t.acceptance,
        children: tasks.filter((x) => x.parent === t.id).map(childOfTask),
        fields: fieldsOf(record),
        parentChoices,
        created: t.created,
        creator: t.creator,
        updated: t.updated,
        paths: [],
        task: t,
        node: undefined,
        record,
      };
      const actions: WorkActions = {
        setTitle: (title) => void s.updateTask(t.id, { title }),
        saveBody: (goal) => scope.current.updateTask(t.id, { goal }),
        latestBody: () => scope.current.helpers.taskById(t.id)?.goal ?? "",
        setAcceptance: (acceptance) => void s.updateTask(t.id, { acceptance }),
        setState: (state) => {
          if (worked) void s.updateTask(t.id, { workState: state });
          else s.setStatus(t.id, state as TaskStatus);
        },
        setOwner: ({ assignment, label }) =>
          void s.updateTask(t.id, { assignee: assignment, ownerLabel: label }),
        setParent: (parentId) => s.moveTask(t.id, parentId),
        setType: () => undefined,
        setField: (key, value) => {
          if (record) s.updateItem(record.table.id, record.row.id, { [key]: value });
        },
      };
      return { work, actions };
    }

    const n = node!;
    const definition = workType(types, n.workType);
    const agent = agentById(n.owner);
    const inherited =
      !agent && !n.ownerLabel
        ? s.helpers.ownerOf({ node: n.parent ?? "", assignee: null }).agent
        : undefined;
    const record = recordOf(n.id);
    const parentType = n.parent ? nodeById(n.parent)?.workType : undefined;
    const typeChoices: StateChoice[] = (types ?? [])
      .filter(
        (type) =>
          type.role !== "project" && (!parentType || canContain(types, parentType, type.id)),
      )
      .map((type) => ({ value: type.id, label: type.label }));
    const below = new Set<string>();
    const walk = (parentId: string) =>
      nodes.filter((x) => x.parent === parentId).forEach((x) => (below.add(x.id), walk(x.id)));
    walk(n.id);
    const parentChoices: ParentChoice[] = nodes
      .filter(
        (x) =>
          x.id !== n.id &&
          !below.has(x.id) &&
          (!types || canContain(types, x.workType, n.workType)),
      )
      .map((x) => ({
        id: x.id,
        title: x.title,
        depth: depthOfNode(x.id),
        kind: kindLabel(x.workType),
      }));
    const latest = () => scope.current.helpers.nodeById(n.id) ?? n;
    const save = (patch: Partial<Parameters<typeof s.saveNode>[0]>) => {
      const current = latest();
      return scope.current.saveNode({
        id: current.id,
        title: current.title,
        parent: current.parent,
        owner: current.owner,
        summary: current.summary,
        paths: current.paths,
        docs: current.docs,
        ...(current.workType ? { workType: current.workType } : {}),
        ...(current.workState ? { workState: current.workState } : {}),
        ...(current.ownerLabel !== undefined ? { ownerLabel: current.ownerLabel } : {}),
        ...(current.acceptance !== undefined ? { acceptance: current.acceptance } : {}),
        ...patch,
      });
    };
    const work: Work = {
      kind: "node",
      id: n.id,
      title: n.title,
      crumbs: crumbsOfNode(n.parent),
      parentId: n.parent,
      type: { id: n.workType, label: definition?.label ?? msg("节点") },
      typeChoices: definition?.role === "project" ? [] : typeChoices,
      state: {
        value: n.workState,
        label: workStateLabel(types, n),
        tone: stateTone(n.workState),
        live: workIsRunning(types, n),
        choices: (definition?.states ?? []).map((value) => ({
          value,
          label: definition?.stateLabels[value] ?? value,
        })),
      },
      owner: {
        assignment: n.owner,
        agent,
        label: n.ownerLabel ?? "",
        inherited,
        inheritedAssignment: n.owner
          ? undefined
          : s.helpers.ownerOf({ node: n.parent ?? "", assignee: null }).assignment,
      },
      body: n.summary,
      acceptance: n.acceptance ?? "",
      children: [
        ...nodes.filter((x) => x.parent === n.id).map(childOfNode),
        ...tasks.filter((x) => x.node === n.id && !x.parent).map(childOfTask),
      ],
      fields: fieldsOf(record),
      parentChoices: definition?.role === "project" ? [] : parentChoices,
      created: undefined,
      creator: undefined,
      updated: record?.row.updated,
      paths: n.paths,
      task: undefined,
      node: n,
      record,
    };
    const actions: WorkActions = {
      setTitle: (title) => void save({ title }),
      saveBody: async (summary) => (await save({ summary })) !== null,
      latestBody: () => scope.current.helpers.nodeById(n.id)?.summary,
      setAcceptance: (acceptance) => void save({ acceptance }),
      setState: (workState) => void save({ workState }),
      setOwner: ({ assignment, label }) =>
        void save({ owner: assignment, ownerLabel: label, replaceOwner: true }),
      setParent: (parent) => void save({ parent }),
      setType: (workTypeId) => void save({ workType: workTypeId }),
      setField: (key, value) => {
        if (record) s.updateItem(record.table.id, record.row.id, { [key]: value });
      },
    };
    return { work, actions };
  }, [task, node, types, nodes, tasks, tables, s, scope]);
}
