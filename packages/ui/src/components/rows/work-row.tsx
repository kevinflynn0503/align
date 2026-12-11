import type { WorkAssignee } from "@align/contracts";
import { IconChevronRight } from "@tabler/icons-react";
import type { DragEvent, KeyboardEvent, MouseEvent, ReactNode, SyntheticEvent } from "react";
import { useMemo } from "react";

import {
  type Agent,
  STATUS,
  type Task,
  type TaskStatus,
  type TreeNode,
  type WorkType,
} from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useStore, workStateLabel, workType } from "../../store.js";
import { workIsClosed, workIsRunning } from "../../store/work-types.js";
import {
  OwnerPicker,
  PriorityMark,
  priorityLevel,
  type StateChoice,
  StatusPicker,
} from "../pickers/index.js";
import { Chip, NodeMark, Timestamp } from "../primitives.js";

import { ProgressRing } from "./progress-ring.js";

/*
 * The one row a piece of work is listed as (interaction §5): the list and the
 * tree render this same component, the tree adding an indent and a fold
 * chevron. Every column keeps its width whether or not it has something to
 * show, so nothing moves on hover; the state dot and the owner avatar are the
 * pickers that change them, right there in the row.
 */

const TASK_STATES: StateChoice[] = (Object.keys(STATUS) as TaskStatus[]).map((value) => ({
  value,
  label: msg(STATUS[value].label),
}));

export interface WorkRowFold {
  count: number;
  expanded: boolean;
  onToggle: () => void;
}

export interface WorkRowProps {
  task?: Task | undefined;
  node?: TreeNode | undefined;
  /** Tree depth; every level indents 16px. */
  depth?: number;
  /** Tree rows keep a 16px chevron slot; `fold` puts the chevron in it. */
  tree?: boolean;
  fold?: WorkRowFold | undefined;
  /** A drag is hovering over this row, ready to drop. */
  over?: boolean;
  draggable?: boolean;
  onDragStart?: ((event: DragEvent<HTMLDivElement>) => void) | undefined;
  onDragOver?: ((event: DragEvent<HTMLDivElement>) => void) | undefined;
  onDragLeave?: ((event: DragEvent<HTMLDivElement>) => void) | undefined;
  onDrop?: ((event: DragEvent<HTMLDivElement>) => void) | undefined;
}

/** ⌘-click (Ctrl elsewhere) or a middle click asks for a new tab, as in a browser. */
function inNewTab(e: { metaKey: boolean; ctrlKey: boolean; button?: number }) {
  return e.metaKey || e.ctrlKey || e.button === 1 ? { newTab: true } : {};
}

/** Whatever happens inside a picker stays there: the row must not open on it. */
function stop(event: SyntheticEvent) {
  event.stopPropagation();
}

const isDone = (types: readonly WorkType[] | undefined, t: Task) => workIsClosed(types, t);

export function WorkRow({
  task,
  node,
  depth = 0,
  tree = false,
  fold,
  over = false,
  draggable,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
}: WorkRowProps) {
  const s = useStore();
  const types = s.project?.workTypes;
  const { nodes, tasks, tables, agents } = s;
  const id = task?.id ?? node?.id ?? "";
  const title = task?.title ?? node?.title ?? "";

  // The record this work is a row of, when a table has it: a task's origin
  // record, or the node itself (a requirement is a node and a row at once).
  const record = useMemo(() => {
    const rowId = task ? task.fromRecord?.id : node?.id;
    if (!rowId) return undefined;
    for (const table of tables) {
      const row = table.rows.find((r) => r.id === rowId);
      if (row) return { table, row };
    }
    return undefined;
  }, [task, node, tables]);
  const priority = record?.table.columns.find(
    (column) => column.key === "priority" && column.type === "select",
  );
  const sources = record?.row.values.source?.split(/[,\s]+/).filter(Boolean).length ?? 0;
  const origin = task?.fromRecord
    ? tables
        .find((table) => table.id === task.fromRecord!.table)
        ?.rows.find((row) => row.id === task.fromRecord!.id)
    : undefined;

  const progress = useMemo(() => {
    let children: Task[];
    if (task) children = tasks.filter((t) => t.parent === task.id);
    else if (node) {
      const below = new Set([node.id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const n of nodes)
          if (n.parent && below.has(n.parent) && !below.has(n.id)) {
            below.add(n.id);
            grew = true;
          }
      }
      children = tasks.filter((t) => below.has(t.node));
    } else children = [];
    return {
      done: children.filter((t) => isDone(types, t)).length,
      total: children.length,
    };
  }, [task, node, nodes, tasks, types]);

  // state and owner, resolved the way the detail resolves them (use-work.ts)
  let state: {
    value: string | undefined;
    label: string | undefined;
    live: boolean;
    choices: StateChoice[];
    set: (value: string) => void;
  };
  let owner: {
    agent: Agent | undefined;
    label: string;
    inherited: Agent | undefined;
    inheritedAssignment?: WorkAssignee | null | undefined;
    set: (owner: { assignment: WorkAssignee | null; label: string }) => void;
  };
  if (task) {
    const definition = workType(types, task.workType);
    const worked = definition && task.workState !== undefined;
    state = {
      value: worked ? task.workState : task.status,
      label: worked ? workStateLabel(types, task) : msg(STATUS[task.status].label),
      live: task.status === "running",
      choices: worked
        ? definition.states.map((value) => ({
            value,
            label: definition.stateLabels[value] ?? value,
          }))
        : TASK_STATES,
      set: (value) => {
        if (worked) void s.updateTask(task.id, { workState: value });
        else s.setStatus(task.id, value as TaskStatus);
      },
    };
    const agent = s.helpers.agentById(task.assignee);
    owner = {
      agent,
      label: task.ownerLabel ?? "",
      inheritedAssignment: task.assignee ? undefined : s.helpers.ownerOf(task).assignment,
      inherited: !agent && !task.ownerLabel ? s.helpers.ownerOf(task).agent : undefined,
      set: ({ assignment, label }) =>
        void s.updateTask(task.id, { assignee: assignment, ownerLabel: label }),
    };
  } else if (node) {
    const definition = workType(types, node.workType);
    const save = (patch: {
      workState?: string;
      owner?: WorkAssignee | null;
      ownerLabel?: string;
    }) => {
      const current = s.helpers.nodeById(node.id) ?? node;
      return s.saveNode({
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
    state = {
      value: node.workState,
      label: workStateLabel(types, node),
      live: workIsRunning(types, node),
      choices: (definition?.states ?? []).map((value) => ({
        value,
        label: definition?.stateLabels[value] ?? value,
      })),
      set: (workState) => void save({ workState }),
    };
    const agent = s.helpers.agentById(node.owner);
    owner = {
      agent,
      label: node.ownerLabel ?? "",
      inheritedAssignment: node.owner
        ? undefined
        : s.helpers.ownerOf({ node: node.parent ?? "", assignee: null }).assignment,
      inherited:
        !agent && !node.ownerLabel
          ? s.helpers.ownerOf({ node: node.parent ?? "", assignee: null }).agent
          : undefined,
      set: ({ assignment, label }) => void save({ owner: assignment, ownerLabel: label }),
    };
  } else return null;

  const kind = task ? "task" : "node";
  const selected =
    (s.panel.kind === kind && s.panel.id === id) || (Boolean(task) && s.selectedId === id);
  const hasState = state.choices.length > 0 || Boolean(state.value);
  const updated = task?.updated ?? record?.row.updated ?? "";

  const open = (options: { newTab?: boolean }) =>
    s.open(task ? { kind: "task", id, tab: "detail" } : { kind: "node", id }, options);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open(inNewTab(event));
    }
  };
  const onAuxClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button === 1) open({ newTab: true });
  };

  const statusPicker = (
    <StatusPicker
      value={state.value}
      label={state.label}
      choices={state.choices}
      onChange={state.set}
      pulse={state.live}
    />
  );

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={title}
      data-task-id={task ? id : undefined}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={(event) => open(inNewTab(event))}
      onAuxClick={onAuxClick}
      onKeyDown={onKeyDown}
      style={{ paddingLeft: 8 + depth * 16 }}
      className={cn(
        "flex h-(--row) w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg pr-2 text-left text-[13px] text-text-1 transition-colors hover:bg-hover",
        (selected || over) && "bg-purple-bg hover:bg-purple-bg",
        draggable && "active:cursor-grabbing",
      )}
    >
      {tree && (
        <span className="grid size-4 shrink-0 place-items-center">
          {fold && fold.count > 0 && <FoldChevron title={title} {...fold} />}
        </span>
      )}
      {/* the leading slot never changes width: bars, a type mark, or the state dot */}
      <span className="grid size-4 shrink-0 place-items-center">
        {priority ? (
          <PriorityMark
            level={priorityLevel(record?.row.values.priority, priority.options ?? [])}
          />
        ) : node ? (
          <NodeMark title={title} size={16} />
        ) : hasState ? (
          <PickerSlot>{statusPicker}</PickerSlot>
        ) : null}
      </span>
      {hasState && (priority || node) && <PickerSlot>{statusPicker}</PickerSlot>}
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          node ? "font-medium" : task && isDone(types, task) ? "text-text-3" : "",
        )}
        title={title}
      >
        {title}
      </span>
      {progress.total > 0 && <ProgressRing done={progress.done} total={progress.total} />}
      {sources > 0 && (
        <Chip className="h-5 px-1.5 text-[11px] text-text-3">{msg("原文 · {0}", sources)}</Chip>
      )}
      {task?.fromRecord && (
        <span
          className="inline-flex shrink-0"
          title={origin ? origin.title || msg("未命名") : msg("关联记录已不可用")}
        >
          <NodeMark title={origin?.title || task.fromRecord.title} size={14} />
        </span>
      )}
      <Timestamp>{updated}</Timestamp>
      <PickerSlot>
        <OwnerPicker
          assignment={task?.assignee ?? node?.owner ?? null}
          agent={owner.agent}
          label={owner.label}
          inherited={owner.inherited}
          inheritedAssignment={owner.inheritedAssignment}
          agents={agents}
          runtimes={s.runtimes}
          onChange={owner.set}
        />
      </PickerSlot>
    </div>
  );
}

/**
 * A picker inside the row shows only its mark — the dot, the face — and keeps
 * its words for the screen reader; and nothing that happens in it reaches the
 * row, so choosing a state does not also open the detail.
 */
function PickerSlot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      onClick={stop}
      onAuxClick={stop}
      onKeyDown={stop}
      onDragStart={stop}
      className={cn(
        "inline-flex shrink-0 items-center [&_button>.truncate]:sr-only [&_button]:mx-0 [&_button]:h-6 [&_button]:gap-0 [&_button]:px-1",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Disclosure has its own accessible action while the row continues to open the work. */
function FoldChevron({ title, count, expanded, onToggle }: WorkRowFold & { title: string }) {
  return (
    <span
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      aria-label={
        expanded ? msg("收起 {0} 的子项", title) : msg("展开 {0} 的 {1} 个子项", title, count)
      }
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          onToggle();
        }
      }}
      className="grid size-4 shrink-0 place-items-center rounded text-text-3 hover:bg-active hover:text-text-1"
    >
      <IconChevronRight size={14} className={cn("transition-transform", expanded && "rotate-90")} />
    </span>
  );
}
