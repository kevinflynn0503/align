import { Tooltip } from "@mantine/core";
import type { WorkAssignee } from "@align/contracts";
import {
  IconChevronRight,
  IconFolderPlus,
  IconGitBranch,
  IconMessageCircle,
  IconPlus,
  IconUserOff,
  IconUserPlus,
} from "@tabler/icons-react";
import { type DragEvent, type SyntheticEvent, useEffect, useMemo, useState } from "react";

import { AgentAvatar } from "../../components/agent-avatar.js";
import { type DeleteTarget, DeleteWorkModal } from "../../components/confirm-modal.js";
import { Deletable } from "../../components/deletable.js";
import { FLOATING_COMPOSER_PAD } from "../../components/floating-composer.js";
import {
  PersonMark,
  PickerGroup,
  PickerOption,
  PropertyPicker,
  type StateChoice,
  StateDot,
  stateTone,
} from "../../components/pickers/index.js";
import { CreateMenu } from "../../components/create-menu.js";
import { Button, NodeMark, Timestamp } from "../../components/primitives.js";
import { QuickTaskInput } from "../../components/quick-task-input.js";
import { type Agent, STATUS, type Task, type TaskStatus, type TreeNode } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { LIST_ENTRANCE_CAP, ListItem } from "../../components/transitions.js";
import { canContain, draftKeys, useStore, workStateLabel, workType } from "../../store.js";
import { workIsClosed } from "../../store/work-types.js";

type TreeFilter = "all" | "active" | "done";

function stop(e: SyntheticEvent) {
  e.stopPropagation();
}

function ChannelTreeRow({
  node,
  task,
  depth,
  childCount,
  expanded,
  onToggle,
  doneSubCount,
  totalSubCount,
  onDelete,
  over,
  draggable,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  node?: TreeNode | undefined;
  task?: Task | undefined;
  depth: number;
  childCount: number;
  expanded: boolean;
  onToggle: () => void;
  doneSubCount: number;
  totalSubCount: number;
  onDelete: () => void;
  over?: boolean | undefined;
  draggable?: boolean | undefined;
  onDragStart?: ((e: DragEvent<HTMLDivElement>) => void) | undefined;
  onDragOver?: ((e: DragEvent<HTMLDivElement>) => void) | undefined;
  onDragLeave?: ((e: DragEvent<HTMLDivElement>) => void) | undefined;
  onDrop?: ((e: DragEvent<HTMLDivElement>) => void) | undefined;
}) {
  const s = useStore();
  const types = s.project?.workTypes;
  const id = task?.id ?? node?.id ?? "";
  const title = task?.title ?? node?.title ?? "";
  const isClosed = task ? workIsClosed(types, task) : false;

  const taskStateChoices: StateChoice[] = (Object.keys(STATUS) as TaskStatus[]).map((value) => ({
    value,
    label: msg(STATUS[value].label),
  }));

  let stateValue: string | undefined;
  let stateLabel = "";
  let stateLive = false;
  let stateChoices: StateChoice[] = [];
  let setStateValue: (val: string) => void = () => {};

  let explicitAgent: Agent | undefined;
  let explicitPersonName: string | undefined;
  let textOwnerLabel = "";
  let inheritedAgent: Agent | undefined;
  const currentAssignment: WorkAssignee | null = task?.assignee ?? node?.owner ?? null;
  let setOwnerValue: (next: { assignment: WorkAssignee | null; label: string }) => void = () => {};
  let typeLabel = "";

  if (task) {
    const def = workType(types, task.workType);
    const worked = def && task.workState !== undefined;
    stateValue = worked ? task.workState : task.status;
    stateLabel = worked ? (workStateLabel(types, task) ?? "") : msg(STATUS[task.status].label);
    stateLive = Boolean(task.runLive);
    stateChoices = worked
      ? def.states.map((v) => ({ value: v, label: def.stateLabels[v] ?? v }))
      : taskStateChoices;
    setStateValue = (v) => {
      if (worked) void s.updateTask(task.id, { workState: v });
      else s.setStatus(task.id, v as TaskStatus);
    };
    if (def && def.id !== "task") typeLabel = def.label;

    explicitAgent = s.helpers.agentById(task.assignee);
    if (task.assignee?.kind === "person") {
      explicitPersonName =
        s.people.find((p) => p.id === task.assignee?.id)?.name ?? task.ownerLabel;
    }
    if (!explicitAgent && !explicitPersonName) {
      if (task.ownerLabel?.trim()) textOwnerLabel = task.ownerLabel.trim();
      else inheritedAgent = s.helpers.ownerOf(task).agent;
    }
    setOwnerValue = ({ assignment, label }) =>
      void s.updateTask(task.id, { assignee: assignment, ownerLabel: label });
  } else if (node) {
    const def = workType(types, node.workType);
    stateValue = node.workState ?? def?.states[0];
    stateLabel = workStateLabel(types, node) ?? "";
    stateChoices = (def?.states ?? []).map((v) => ({
      value: v,
      label: def?.stateLabels[v] ?? v,
    }));
    setStateValue = (v) => {
      const curr = s.helpers.nodeById(node.id) ?? node;
      void s.saveNode({ ...curr, workState: v });
    };
    if (def && def.id !== "module") typeLabel = def.label;

    explicitAgent = s.helpers.agentById(node.owner);
    if (node.owner?.kind === "person") {
      explicitPersonName = s.people.find((p) => p.id === node.owner?.id)?.name ?? node.ownerLabel;
    }
    if (!explicitAgent && !explicitPersonName && node.ownerLabel?.trim()) {
      textOwnerLabel = node.ownerLabel.trim();
    }
    setOwnerValue = ({ assignment, label }) => {
      const curr = s.helpers.nodeById(node.id) ?? node;
      void s.saveNode({ ...curr, owner: assignment, ownerLabel: label, replaceOwner: true });
    };
  }

  const handleOpen = () => {
    if (task) s.open({ kind: "task", id: task.id, tab: "detail" });
    else if (node) s.open({ kind: "node", id: node.id });
  };

  const liveAgents = s.agents.filter((a) => !a.archived);
  const livePeople = s.people.filter((p) => !p.archived);
  const branchName = task?.branch;
  const updated = task?.updated ?? "";

  return (
    <Deletable
      name={title}
      deleteLabel={task ? msg("删除任务") : msg("删除节点")}
      onDelete={onDelete}
      dotsClassName="right-2 top-1/2 -translate-y-1/2"
    >
      <div
        role="button"
        tabIndex={0}
        data-task-id={task ? id : undefined}
        draggable={draggable}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onClick={handleOpen}
        onKeyDown={(e) => {
          if (e.key === "Enter") handleOpen();
        }}
        style={{ paddingLeft: 8 + depth * 18 }}
        className={cn(
          "group flex h-(--row) w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg pr-9 text-left text-[13px] transition-colors hover:bg-hover",
          node && "mt-0.5 bg-panel-2/40",
          over && "bg-selected",
        )}
      >
        <span className="grid size-4 shrink-0 place-items-center">
          {childCount > 0 && (
            <Tooltip
              label={expanded ? msg("收起 {0} 的子项", title) : msg("展开 {0} 的子项", title)}
            >
              <button
                type="button"
                aria-label={
                  expanded ? msg("收起 {0} 的子项", title) : msg("展开 {0} 的子项", title)
                }
                onClick={(e) => {
                  e.stopPropagation();
                  onToggle();
                }}
                className="grid size-4 cursor-pointer place-items-center rounded text-text-3 hover:text-text-1"
              >
                <IconChevronRight
                  size={13}
                  className={cn("transition-transform duration-150", expanded && "rotate-90")}
                />
              </button>
            </Tooltip>
          )}
        </span>

        {node ? (
          <NodeMark title={title} size={16} />
        ) : stateChoices.length > 0 ? (
          <span onClick={stop} onKeyDown={stop} className="inline-flex shrink-0 items-center">
            <PropertyPicker
              label={msg("状态")}
              width={184}
              className="mx-0 h-6 w-5 justify-center px-0"
              trigger={<StateDot tone={stateTone(stateValue)} pulse={stateLive} />}
              onSelect={setStateValue}
            >
              {stateChoices.map((choice) => (
                <PickerOption
                  key={choice.value}
                  value={choice.value}
                  selected={choice.value === stateValue}
                  icon={<StateDot tone={stateTone(choice.value)} />}
                >
                  {choice.label}
                </PickerOption>
              ))}
            </PropertyPicker>
          </span>
        ) : null}

        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            node ? "font-medium text-text-1" : isClosed ? "text-text-3" : "text-text-1",
          )}
          title={title}
        >
          {title}
        </span>

        {task && branchName && !isClosed && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              s.open({ kind: "task", id: task.id, tab: "detail", pane: "diff" });
            }}
            title={branchName}
            className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded bg-panel-2 px-1.5 font-mono text-[11px] text-text-3 transition-colors hover:bg-selected hover:text-purple"
          >
            <IconGitBranch size={11} />
            <span>{branchName.replace(/^(wt|agent)\//, "")}</span>
          </button>
        )}

        {typeLabel && (
          <span className="hidden h-5 shrink-0 items-center whitespace-nowrap rounded bg-panel-2 px-1.5 text-[11px] text-text-3 md:inline-flex">
            {typeLabel}
          </span>
        )}

        {totalSubCount > 0 && (
          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-text-3">
            {doneSubCount}/{totalSubCount}
          </span>
        )}

        {stateLabel && (
          <span
            className={cn(
              "hidden w-[68px] shrink-0 truncate whitespace-nowrap text-right text-[11.5px] sm:inline",
              task?.status === "running"
                ? "text-blue"
                : task?.status === "waiting"
                  ? "text-amber"
                  : task?.status === "review"
                    ? "text-purple"
                    : "text-text-3",
            )}
          >
            {stateLabel}
          </span>
        )}

        <Timestamp className="hidden md:inline">{updated}</Timestamp>

        <span
          onClick={stop}
          onKeyDown={stop}
          className="inline-flex w-[96px] shrink-0 items-center justify-end"
        >
          <PropertyPicker
            label={msg("负责人")}
            width={216}
            className="mx-0 h-6 max-w-full justify-end px-1"
            trigger={
              explicitAgent ? (
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-text-2">
                  <AgentAvatar agent={explicitAgent} size={17} badge={false} />
                  <span className="min-w-0 truncate">{explicitAgent.name}</span>
                </span>
              ) : explicitPersonName ? (
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-text-2">
                  <span className="grid size-[17px] shrink-0 place-items-center rounded-full bg-panel-2 text-[10px] font-medium text-text-2">
                    {explicitPersonName.slice(0, 1)}
                  </span>
                  <span className="min-w-0 truncate">{explicitPersonName}</span>
                </span>
              ) : textOwnerLabel ? (
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-text-3">
                  <span className="grid size-[17px] shrink-0 place-items-center rounded-full bg-panel-2 font-mono text-[10px] text-text-3">
                    {textOwnerLabel.slice(0, 1)}
                  </span>
                  <span className="min-w-0 truncate">{textOwnerLabel}</span>
                </span>
              ) : inheritedAgent ? (
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-text-3 opacity-75">
                  <AgentAvatar agent={inheritedAgent} size={16} badge={false} />
                  <span className="min-w-0 truncate">{inheritedAgent.name}</span>
                </span>
              ) : (
                <span className="grid size-[18px] shrink-0 place-items-center rounded-full text-text-4 opacity-0 transition-opacity group-hover:opacity-100">
                  <IconUserPlus size={13} />
                </span>
              )
            }
            onSelect={(val) => {
              if (val === "none") return setOwnerValue({ assignment: null, label: "" });
              const [kind, rawId] = val.split(":");
              if (kind === "agent" && rawId) {
                const found = s.agents.find((a) => a.id === rawId);
                if (found)
                  setOwnerValue({ assignment: { kind: "agent", id: found.id }, label: found.name });
              } else if (kind === "person" && rawId) {
                const found = s.people.find((p) => p.id === rawId);
                if (found)
                  setOwnerValue({
                    assignment: { kind: "person", id: found.id },
                    label: found.name,
                  });
              }
            }}
          >
            <PickerOption
              value="none"
              selected={!currentAssignment}
              icon={<IconUserOff size={14} />}
            >
              {msg("未指定（跟随频道默认）")}
            </PickerOption>
            {liveAgents.length > 0 && (
              <PickerGroup label={msg("智能体")}>
                {liveAgents.map((a) => (
                  <PickerOption
                    key={a.id}
                    value={`agent:${a.id}`}
                    selected={currentAssignment?.kind === "agent" && currentAssignment.id === a.id}
                    icon={<AgentAvatar agent={a} size={16} badge={false} />}
                  >
                    {a.name}
                  </PickerOption>
                ))}
              </PickerGroup>
            )}
            {livePeople.length > 0 && (
              <PickerGroup label={msg("协作成员")}>
                {livePeople.map((p) => (
                  <PickerOption
                    key={p.id}
                    value={`person:${p.id}`}
                    selected={currentAssignment?.kind === "person" && currentAssignment.id === p.id}
                    icon={<PersonMark />}
                  >
                    {p.name}
                  </PickerOption>
                ))}
              </PickerGroup>
            )}
          </PropertyPicker>
        </span>
      </div>
    </Deletable>
  );
}

export function ChannelWorkTree({
  rootNodeId,
  searchQuery,
  floatingComposer = false,
}: {
  rootNodeId: string;
  searchQuery?: string | undefined;
  /** A floating composer sits over the bottom of the page: keep the last rows clear of it. */
  floatingComposer?: boolean;
}) {
  const s = useStore();
  const types = s.project?.workTypes;
  const rootNode = s.nodes.find((n) => n.id === rootNodeId);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [doneCollapsed, setDoneCollapsed] = useState(true);
  const [filter, setFilter] = useState<TreeFilter>("all");
  const [over, setOver] = useState<string | null>(null);
  const [addingModule, setAddingModule] = useState(false);
  const [moduleTitle, setModuleTitle] = useState("");
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const normalizedQuery = (searchQuery ?? "").trim().toLowerCase();

  useEffect(() => {
    setFilter("all");
    setDoneCollapsed(true);
    setAddingModule(false);
    setModuleTitle("");
  }, [rootNodeId]);

  const subtreeIds = useMemo(() => {
    const set = new Set<string>([rootNodeId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of s.nodes) {
        if (n.parent && set.has(n.parent) && !set.has(n.id)) {
          set.add(n.id);
          grew = true;
        }
      }
    }
    return set;
  }, [s.nodes, rootNodeId]);

  const subtreeNodes = useMemo(
    () => s.nodes.filter((n) => subtreeIds.has(n.id)),
    [s.nodes, subtreeIds],
  );

  const channelTasks = useMemo(
    () => s.tasks.filter((t) => subtreeIds.has(t.node)),
    [s.tasks, subtreeIds],
  );

  const activeTotalCount = useMemo(
    () => channelTasks.filter((t) => !workIsClosed(types, t)).length,
    [channelTasks, types],
  );
  const doneTotalCount = channelTasks.length - activeTotalCount;

  const matchesFilter = (t: Task) => {
    if (normalizedQuery && !t.title.toLowerCase().includes(normalizedQuery)) return false;
    const closed = workIsClosed(types, t);
    if (filter === "active") return !closed;
    if (filter === "done") return closed;
    return true;
  };

  const order = useMemo(() => {
    const out: [TreeNode, number][] = [];
    const seen = new Set<string>();
    const walk = (node: TreeNode, depth: number) => {
      if (seen.has(node.id)) return;
      seen.add(node.id);
      out.push([node, depth]);
      if (collapsed.has(node.id)) return;
      subtreeNodes
        .filter((child) => child.parent === node.id)
        .forEach((child) => walk(child, depth + 1));
    };
    subtreeNodes.filter((n) => n.parent === rootNodeId).forEach((child) => walk(child, 0));
    return out;
  }, [subtreeNodes, rootNodeId, collapsed]);

  // A channel of dozens of rows does not animate each one in.
  const longList = channelTasks.length + order.length > LIST_ENTRANCE_CAP;

  const tasksByNode = useMemo(() => {
    const groups = new Map<string, { task: Task; depth: number }[]>();
    for (const node of subtreeNodes) {
      const tasks = channelTasks.filter((t) => t.node === node.id);
      const rows: { task: Task; depth: number }[] = [];
      const visited = new Set<string>();
      const visit = (t: Task, depth: number) => {
        if (visited.has(t.id)) return;
        visited.add(t.id);
        rows.push({ task: t, depth });
        if (collapsed.has(t.id)) return;
        tasks.filter((child) => child.parent === t.id).forEach((child) => visit(child, depth + 1));
      };
      tasks.filter((t) => !tasks.some((p) => p.id === t.parent)).forEach((t) => visit(t, 0));
      tasks.forEach((t) => visit(t, 0));
      groups.set(node.id, rows);
    }
    return groups;
  }, [subtreeNodes, channelTasks, collapsed]);

  const rootDirectTasks = useMemo(
    () => (tasksByNode.get(rootNodeId) ?? []).filter(({ task }) => matchesFilter(task)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasksByNode, rootNodeId, normalizedQuery, filter, types],
  );

  const rootActiveTasks = useMemo(
    () => rootDirectTasks.filter(({ task }) => !workIsClosed(types, task)),
    [rootDirectTasks, types],
  );
  const rootDoneTasks = useMemo(
    () => rootDirectTasks.filter(({ task }) => workIsClosed(types, task)),
    [rootDirectTasks, types],
  );

  const showDoneExpanded =
    filter === "done" ||
    Boolean(normalizedQuery) ||
    !doneCollapsed ||
    (rootActiveTasks.length === 0 && order.length === 0);

  const setOrder = s.setOrder;
  useEffect(() => {
    const orderedIds = [
      ...rootActiveTasks.map(({ task }) => task.id),
      ...(showDoneExpanded ? rootDoneTasks.map(({ task }) => task.id) : []),
      ...order.flatMap(([n]) =>
        collapsed.has(n.id) ? [] : (tasksByNode.get(n.id) ?? []).map(({ task }) => task.id),
      ),
    ];
    setOrder(orderedIds);
  }, [rootActiveTasks, rootDoneTasks, showDoneExpanded, order, collapsed, tasksByNode, setOrder]);

  const toggleFold = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const dropOnNode = (target: TreeNode, transfer: DataTransfer) => {
    const taskId = transfer.getData("task");
    const nodeId = transfer.getData("work-node");
    const moving = taskId ? s.helpers.taskById(taskId) : s.nodes.find((n) => n.id === nodeId);
    if (!moving || moving.id === target.id) return;
    if (!canContain(types, target.workType, moving.workType)) {
      s.toast(msg("此类型不能放在所选父节点下"));
      return;
    }
    if (taskId) s.moveTask(taskId, target.id);
    else void s.saveNode({ ...(moving as TreeNode), parent: target.id });
  };

  const countSubProgress = (nodeId: string) => {
    const below = new Set([nodeId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of subtreeNodes) {
        if (n.parent && below.has(n.parent) && !below.has(n.id)) {
          below.add(n.id);
          grew = true;
        }
      }
    }
    const list = channelTasks.filter((t) => below.has(t.node));
    return {
      done: list.filter((t) => workIsClosed(types, t)).length,
      total: list.length,
    };
  };

  const handleCreateModule = async () => {
    const title = moduleTitle.trim();
    if (!title || !rootNode) return;
    setModuleTitle("");
    setAddingModule(false);
    await s.saveNode({
      title,
      parent: rootNode.id,
      owner: null,
      ownerLabel: "",
      summary: "",
      paths: [],
      docs: [],
      workType: "module",
    });
  };

  const renderTaskRow = (t: Task, depth: number, index?: number) => {
    const subTasks = channelTasks.filter((c) => c.parent === t.id);
    return (
      <ListItem key={t.id} index={index} long={longList}>
        <ChannelTreeRow
          task={t}
          depth={depth}
          childCount={subTasks.length}
          expanded={!collapsed.has(t.id)}
          onToggle={() => toggleFold(t.id)}
          doneSubCount={subTasks.filter((c) => workIsClosed(types, c)).length}
          totalSubCount={subTasks.length}
          onDelete={() => setDeleting({ kind: "task", id: t.id })}
          draggable
          onDragStart={(e) => e.dataTransfer.setData("task", t.id)}
        />
      </ListItem>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Action & Filter Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line-1 px-5 py-2">
        <div className="flex min-w-0 items-center gap-1">
          {(
            [
              { id: "all", label: msg("全部"), count: channelTasks.length },
              { id: "active", label: msg("进行中"), count: activeTotalCount },
              { id: "done", label: msg("已完成"), count: doneTotalCount },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={cn(
                "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11.5px] transition-colors",
                filter === item.id
                  ? "bg-selected font-medium text-text-1"
                  : "text-text-3 hover:bg-hover hover:text-text-1",
              )}
            >
              <span>{item.label}</span>
              <span className="font-mono text-[10.5px] tabular-nums opacity-75">{item.count}</span>
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <CreateMenu
            choices={[
              {
                id: "task",
                label: msg("任务"),
                icon: <IconPlus size={14} />,
                isDefault: true,
                onSelect: () => s.openNewTask(rootNodeId),
              },
              {
                id: "module",
                label: msg("子模块"),
                icon: <IconFolderPlus size={14} />,
                onSelect: () => setAddingModule(true),
              },
              {
                id: "chat",
                label: msg("通过对话新建"),
                icon: <IconMessageCircle size={14} />,
                onSelect: () => {
                  s.setDraft(
                    draftKeys.coordinator(s.project?.id),
                    msg("在 #{0} 下新建：", rootNode?.title ?? rootNodeId),
                  );
                  s.go("chat");
                },
              },
            ]}
            trigger={
              <Button variant="primary" size="xs" leftSection={<IconPlus size={13} />}>
                {msg("新建")}
              </Button>
            }
          />
        </div>
      </div>

      {/* Scrollable Tree Content */}
      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto px-4 pt-2.5",
          floatingComposer ? FLOATING_COMPOSER_PAD : "pb-2.5",
        )}
      >
        {addingModule && (
          <div className="mb-2 flex h-(--row) items-center gap-2 rounded-lg border border-line-2 bg-panel-2 px-2.5 text-[12.5px]">
            <IconFolderPlus size={14} className="shrink-0 text-purple" />
            <input
              autoFocus
              value={moduleTitle}
              onChange={(e) => setModuleTitle(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) void handleCreateModule();
                if (e.key === "Escape") setAddingModule(false);
              }}
              placeholder={msg("输入子模块名称，回车创建…")}
              className="h-full min-w-0 flex-1 bg-transparent text-text-1 outline-none placeholder:text-text-3"
            />
            <Button variant="primary" size="xs" onClick={() => void handleCreateModule()}>
              {msg("创建")}
            </Button>
            <Button variant="ghost" size="xs" onClick={() => setAddingModule(false)}>
              {msg("取消")}
            </Button>
          </div>
        )}

        {/* Top Quick-Add Task Row (always reachable without scrolling) */}
        <QuickTaskInput
          node={rootNodeId}
          leading={<IconPlus size={14} className="shrink-0 text-text-3" />}
          placeholder={msg("在 #{0} 添加新任务，回车创建…", rootNode?.title ?? rootNodeId)}
          className="mb-2 h-(--row) rounded-lg border border-line-1 bg-panel-2/50 px-2.5 text-[12.5px] text-text-3 transition-colors focus-within:border-line-2 focus-within:bg-panel-2 hover:bg-hover"
        />

        {/* 1. Sub-module hierarchy */}
        {order.length > 0 && (
          <section className="mb-3 space-y-0.5">
            {order.map(([n, d], at) => {
              const rawRows = tasksByNode.get(n.id) ?? [];
              const rows = rawRows.filter(({ task }) => matchesFilter(task));
              const nodeMatches =
                !normalizedQuery || n.title.toLowerCase().includes(normalizedQuery);
              if (normalizedQuery && !nodeMatches && rows.length === 0) return null;
              if (filter !== "all" && rows.length === 0 && rawRows.length > 0) return null;
              const childCount =
                subtreeNodes.filter((c) => c.parent === n.id).length +
                channelTasks.filter((t) => t.node === n.id && !t.parent).length;
              const prog = countSubProgress(n.id);

              return (
                <div key={n.id}>
                  <ListItem index={at} long={longList}>
                    <ChannelTreeRow
                      node={n}
                      depth={d}
                      childCount={childCount}
                      expanded={!collapsed.has(n.id)}
                      onToggle={() => toggleFold(n.id)}
                      doneSubCount={prog.done}
                      totalSubCount={prog.total}
                      onDelete={() => setDeleting({ kind: "node", id: n.id })}
                      over={over === n.id}
                      draggable={workType(types, n.workType)?.role !== "project"}
                      onDragStart={(e) => e.dataTransfer.setData("work-node", n.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        setOver(n.id);
                      }}
                      onDragLeave={() => setOver((v) => (v === n.id ? null : v))}
                      onDrop={(e) => {
                        e.preventDefault();
                        setOver(null);
                        dropOnNode(n, e.dataTransfer);
                      }}
                    />
                  </ListItem>
                  {!collapsed.has(n.id) &&
                    rows.map(({ task: t, depth }) => renderTaskRow(t, d + 1 + depth))}
                </div>
              );
            })}
          </section>
        )}

        {/* 2. Direct Active Tasks */}
        {rootActiveTasks.length > 0 && (
          <section className="mb-3">
            {(order.length > 0 || rootDoneTasks.length > 0) && (
              <div className="flex h-7 items-center gap-2 px-2 text-[11.5px] font-medium text-text-3">
                <span>{msg("待处理与进行中")}</span>
                <span className="font-mono tabular-nums">{rootActiveTasks.length}</span>
              </div>
            )}
            {rootActiveTasks.map(({ task: t, depth }, i) => renderTaskRow(t, depth, i))}
          </section>
        )}

        {/* 3. Direct Completed Tasks (Collapsible so history doesn't drown active work) */}
        {rootDoneTasks.length > 0 && (
          <section className="mb-2">
            <button
              type="button"
              onClick={() => setDoneCollapsed((v) => !v)}
              className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md px-2 text-left text-[11.5px] font-medium text-text-3 transition-colors hover:bg-hover hover:text-text-1"
            >
              <IconChevronRight
                size={12.5}
                className={cn(
                  "shrink-0 transition-transform duration-150",
                  showDoneExpanded && "rotate-90",
                )}
              />
              <span>{msg("已完成")}</span>
              <span className="font-mono tabular-nums">{rootDoneTasks.length}</span>
            </button>
            {showDoneExpanded && rootDoneTasks.map(({ task: t, depth }) => renderTaskRow(t, depth))}
          </section>
        )}

        {order.length === 0 && rootDirectTasks.length === 0 && (
          <div className="py-10 text-center text-[12.5px] text-text-3">
            {normalizedQuery
              ? msg("没有匹配的工作项")
              : msg("当前筛选条件下暂无工作项，点击右上角「新建任务」开始。")}
          </div>
        )}
      </div>
      <DeleteWorkModal target={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}
