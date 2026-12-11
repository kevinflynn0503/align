import type { Table, Task, TaskStatus, WorkTypeDefinition } from "@align/contracts";
import { workStateFor, workStatus, workTypesFromDefinition } from "@align/contracts";

/*
 * The demo project's declaration, in the shape of a `.work/definition.yaml`:
 * its types, their states, which types may hang under which, and the words for
 * each state. Its states, roles and children mirror this repository's own
 * `.work/definition.yaml`; the task type declares the board words the demo has
 * always shown (`待派发` / `等你处理` / `待审查`) as its own `state_labels`, the
 * way the real format allows a type to.
 *
 * This object is the ONLY vocabulary in the mock. `WORK_TYPES` is derived from
 * it, and what a state MEANS is not decided here at all — `@align/contracts`
 * work-states owns that, the same function the real Host reads a `.work` state
 * with. Nothing in this file is a second copy of either.
 */
const SCOPE_STATES = ["active", "paused", "archived"];
const WORK_STATES = ["draft", "ready", "in_progress", "blocked", "review", "done", "canceled"];
const SCOPE_CHILDREN = ["module", "feature", "issue", "design", "research", "task"];

/**
 * The words for the states, shared by every type that does not name its own —
 * `state_labels` at the top of a `definition.yaml`. Exported because the second
 * scenario the mock offers (`project-templates`) declares the same long-lived
 * states and must not spell their words a second time.
 */
export const STATE_LABELS = {
  active: "持续维护",
  paused: "暂停",
  archived: "已归档",
  draft: "待明确",
  ready: "可开始",
  in_progress: "进行中",
  blocked: "有阻塞",
  review: "待审阅或验收",
  done: "已完成",
  canceled: "已取消",
} as const;

const DEFINITION = {
  state_labels: STATE_LABELS,
  types: {
    project: { label: "项目", role: "project", states: SCOPE_STATES, children: SCOPE_CHILDREN },
    module: { label: "模块", role: "scope", states: SCOPE_STATES, children: SCOPE_CHILDREN },
    feature: {
      label: "需求",
      role: "work",
      states: WORK_STATES,
      children: ["feature", "task", "design", "research", "issue"],
    },
    issue: {
      label: "缺陷",
      role: "work",
      states: WORK_STATES,
      children: ["task", "research"],
      state_labels: {
        draft: "待排查",
        ready: "待修复",
        in_progress: "修复中",
        review: "待验证",
        done: "已关闭",
      },
    },
    design: { label: "设计", role: "work", states: WORK_STATES, children: ["task", "research"] },
    research: { label: "调研与实验", role: "work", states: WORK_STATES, children: ["task"] },
    task: {
      label: "执行任务",
      role: "task",
      states: WORK_STATES,
      children: ["task"],
      // waiting on a person is 等你处理, ready is 待派发, review is 待审查
      state_labels: { ready: "待派发", blocked: "等你处理", review: "待审查" },
    },
  },
} as const;

export const WORK_TYPES: readonly WorkTypeDefinition[] = workTypesFromDefinition(DEFINITION);

export const TASK_TYPE = "task";
export const MODULE_TYPE = "module";

/** The table each record type is read through; a row of one is a node of the other. */
export const RECORD_TYPES: { readonly [tableId: string]: string } = {
  requirements: "feature",
  bugs: "issue",
};

export function workType(id: string | undefined): WorkTypeDefinition | undefined {
  return WORK_TYPES.find((type) => type.id === id);
}

/** The status column of a record table offers the record type's own states, as the real Host's do. */
export function workTable(t: Table, types: readonly WorkTypeDefinition[] = WORK_TYPES): Table {
  const type = types.find((entry) => entry.id === (t.nodeType ?? RECORD_TYPES[t.id]));
  if (!type) return t;
  return {
    ...t,
    nodeType: type.id,
    columns: t.columns.map((c) =>
      c.key === "status"
        ? {
            key: c.key,
            label: c.label,
            type: "select",
            options: [...type.states],
            optionLabels: { ...type.stateLabels },
          }
        : c,
    ),
  };
}

/** How a `.work` state reads as a task status: the declared type decides, not a word list here. */
export function statusOf(state: string | undefined, typeId: string = TASK_TYPE): TaskStatus {
  return workStatus(workType(typeId), state);
}

/** The `.work` state a task lands in when its status changes, as its type declares it. */
export function stateOf(
  status: TaskStatus,
  typeId: string = TASK_TYPE,
  current: string = "",
): string {
  const type = workType(typeId);
  return type ? workStateFor(type, current, status) : status;
}

/** A status change keeps the `.work` state in step; a state already meaning that status stays as it is. */
export function withStatus(task: Task, status: TaskStatus): Task {
  if (task.workType === undefined || statusOf(task.workState, task.workType) === status)
    return { ...task, status };
  return { ...task, status, workState: stateOf(status, task.workType, task.workState ?? "") };
}
