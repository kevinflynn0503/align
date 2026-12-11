import { OwnerPicker, type Owner } from "../components/pickers/owner-picker.js";
import { Modal, Select, TextInput } from "@mantine/core";
import { IconPlus, IconX } from "@tabler/icons-react";
import { type KeyboardEvent, useRef, useState } from "react";

import { MarkdownEditor } from "../components/editor/index.js";
import { AgentAvatar, Button, IconButton, NodeMark } from "../components/primitives.js";
import type { Task, TreeNode, WorkType } from "../data/model.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";
import { EditorReferencePopover } from "../shell/mention.js";
import { useOpenRef } from "../shell/open-ref.js";
import { canContain, useProjectImages, useStore, workType } from "../store.js";

const BODY_STYLE = [
  ".task-composer-body .md-surface { min-height: calc(10 * var(--prose-size) * var(--prose-leading)); }",
  ".task-composer-body .milkdown-image-block { display: inline-block; vertical-align: top; margin: 4px 8px 4px 0; }",
  ".task-composer-body .milkdown-image-block > .image-wrapper { margin: 0; min-width: 0; }",
  ".task-composer-body .milkdown-image-block > .image-wrapper img { width: auto !important; height: 88px !important; min-height: 0; max-width: 160px; object-fit: cover; border: 1px solid var(--line-2); border-radius: var(--radius-lg); }",
  ".task-composer-body .milkdown-image-block .image-resize-handle, .task-composer-body .milkdown-image-block .caption-input { display: none; }",
  ".task-composer-body .milkdown-image-block .image-wrapper .operation { top: 4px; right: 4px; gap: 4px; }",
  ".task-composer-body .milkdown-image-block .image-wrapper .operation > .operation-item { width: 22px; height: 22px; padding: 3px; }",
  ".task-composer-body .milkdown-image-block .image-wrapper .operation > .operation-item svg { width: 16px; height: 16px; }",
].join("\n");

interface Relative {
  id: string;
  title: string;
  parent: string | null;
  workType: string | undefined;
  depth: number;
}

function relatives(nodes: readonly TreeNode[], tasks: readonly Task[]): Relative[] {
  const rows = [
    ...nodes.map((n) => ({ id: n.id, title: n.title, parent: n.parent, workType: n.workType })),
    ...tasks.map((t) => ({
      id: t.id,
      title: t.title,
      parent: t.parent ?? t.node,
      workType: t.workType,
    })),
  ];
  const ids = new Set(rows.map((row) => row.id));
  const children = new Map<string | null, typeof rows>();
  for (const row of rows) {
    const key = row.parent && ids.has(row.parent) ? row.parent : null;
    children.set(key, [...(children.get(key) ?? []), row]);
  }
  const out: Relative[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const row of children.get(parent) ?? []) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      out.push({ ...row, depth });
      walk(row.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

function parentChoices(
  rows: readonly Relative[],
  types: readonly WorkType[] | undefined,
  kind: string,
): Relative[] {
  return rows.filter((row) => canContain(types, row.workType, kind));
}

function settleParent(
  current: string | null,
  choices: readonly Relative[],
  root: string | undefined,
): string | null {
  if (current && choices.some((row) => row.id === current)) return current;
  if (root && choices.some((row) => row.id === root)) return root;
  return choices[0]?.id ?? null;
}

function joinAcceptance(lines: readonly string[]): string {
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

function ParentSelect({
  choices,
  types,
  value,
  onChange,
}: {
  choices: readonly Relative[];
  types: readonly WorkType[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const byId = new Map(choices.map((row) => [row.id, row]));
  return (
    <Select
      label={msg("上级")}
      placeholder={choices.length ? msg("选择上级") : msg("没有可选的上级")}
      searchable
      allowDeselect={false}
      nothingFoundMessage={msg("没有匹配的节点")}
      value={value}
      onChange={onChange}
      data={choices.map((row) => ({ value: row.id, label: row.title }))}
      renderOption={({ option }) => {
        const row = byId.get(option.value);
        const type = types.find((candidate) => candidate.id === row?.workType);
        return (
          <span
            className="flex min-w-0 flex-1 items-center gap-2"
            style={{ paddingLeft: (row?.depth ?? 0) * 14 }}
          >
            <NodeMark title={option.label} size={16} />
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            {type && (
              <span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">
                {type.label}
              </span>
            )}
          </span>
        );
      }}
    />
  );
}

function AcceptanceList({
  lines,
  onChange,
}: {
  lines: readonly string[];
  onChange: (lines: string[]) => void;
}) {
  const set = (index: number, value: string) =>
    onChange(lines.map((line, i) => (i === index ? value : line)));
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium">{msg("验收条件")}</p>
      <ol className="flex flex-col gap-1.5">
        {lines.map((line, index) => (
          <li key={index} className="flex items-center gap-1.5">
            <span className="w-5 shrink-0 text-right text-[12px] tabular-nums text-text-3">
              {index + 1}.
            </span>
            <TextInput
              className="min-w-0 flex-1"
              aria-label={msg("第 {0} 条验收", index + 1)}
              placeholder={msg("怎样算完成")}
              value={line}
              onChange={(event) => set(index, event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  onChange([...lines.slice(0, index + 1), "", ...lines.slice(index + 1)]);
                }
              }}
            />
            <IconButton
              label={msg("移除第 {0} 条", index + 1)}
              size="sm"
              onClick={() => onChange(lines.filter((_, i) => i !== index))}
            >
              <IconX size={13} />
            </IconButton>
          </li>
        ))}
      </ol>
      <Button
        variant="ghost"
        size="xs"
        leftSection={<IconPlus size={13} />}
        onClick={() => onChange([...lines, ""])}
      >
        {msg("添加一条验收")}
      </Button>
    </div>
  );
}

/** The first line of the body without its Markdown marks: the name a task gets without a title. */
export function firstLineTitle(body: string): string {
  for (const raw of body.split("\n")) {
    const line = raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.|- \[[ x]\])\s*/i, "")
      .replace(/[*_`~]/g, "")
      .trim();
    if (line) return line.length > 60 ? `${line.slice(0, 60)}…` : line;
  }
  return "";
}

export function NewTaskModal() {
  const s = useStore();
  const session = useRef(0);
  const wasOpen = useRef(false);
  if (s.newTaskOpen && !wasOpen.current) session.current += 1;
  wasOpen.current = s.newTaskOpen;
  const taskType = s.project?.workTypes?.find((type) => type.role === "task")?.id ?? "task";
  return (
    <TaskComposer
      key={session.current}
      kind={taskType}
      opened={s.newTaskOpen}
      onClose={s.closeNewTask}
      parent={s.newTaskNode}
      initialBody={s.newTaskDraft}
    />
  );
}

function TaskComposer({
  kind,
  opened,
  onClose,
  parent,
  initialBody,
}: {
  kind: string;
  opened: boolean;
  onClose: () => void;
  parent: string | null;
  initialBody: string;
}) {
  const s = useStore();
  const images = useProjectImages();
  const openRef = useOpenRef();
  const types = s.project?.workTypes ?? [];
  const definition = workType(types, kind);
  const rows = relatives(s.nodes, s.tasks);
  const root = s.nodes.find((n) => workType(types, n.workType)?.role === "project");
  const choices = types.length ? parentChoices(rows, types, kind) : rows;
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(initialBody);
  const [parentId, setParentId] = useState<string | null>(() =>
    settleParent(parent, choices, root?.id),
  );
  const [state, setState] = useState(definition?.states[0] ?? "todo");
  const [owner, setOwner] = useState<Owner>(() => {
    const selected = s.agents.find((agent) => agent.id === s.newTaskAssignee);
    return {
      assignment: selected ? { kind: "agent", id: selected.id } : null,
      label: selected?.name ?? "",
    };
  });
  const [lines, setLines] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const live = s.agents.filter((a) => !a.archived);
  const agent = s.helpers.agentById(owner.assignment);
  const name = title.trim() || firstLineTitle(body);
  const valid = Boolean(
    name &&
    (!definition || definition.states.includes(state)) &&
    parentId &&
    choices.some((row) => row.id === parentId),
  );

  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    try {
      const id = await s.createTask({
        title: name,
        node: parentId!,
        goal: body.trim(),
        acceptance: joinAcceptance(lines),
        assignee: owner.assignment,
        ...(definition ? { workType: kind, workState: state } : {}),
        ownerLabel: owner.label,
      });
      if (!id) return;
      if (agent) void s.dispatch(id);
      s.open({ kind: "task", id, tab: "detail" });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void save();
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title={msg("新任务")} centered radius="lg" size={760}>
      <div className="flex flex-col gap-3" onKeyDown={onKeyDown}>
        <div className="task-composer-body flex min-w-0 flex-col rounded-xl border border-line-2 bg-panel px-4 pb-2 pt-3 transition-colors focus-within:border-purple-border">
          <style>{BODY_STYLE}</style>
          <TextInput
            aria-label={msg("名称")}
            placeholder={msg("标题（可不填，默认用第一行）")}
            variant="unstyled"
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
            styles={{
              input: {
                height: 28,
                minHeight: 28,
                padding: 0,
                fontSize: 15,
                fontWeight: 600,
                color: "var(--text-1)",
              },
            }}
          />
          <div className="max-h-[48vh] min-w-0 overflow-y-auto">
            <MarkdownEditor
              path="new-task-body"
              label={msg("编辑 {0}", msg("正文"))}
              value={body}
              quotes={[]}
              autoFocus
              onChange={setBody}
              onSave={() => void save()}
              onSelect={() => {}}
              onOpenFile={(href) => openRef(href, { newTab: true })}
              onUpload={images.uploadImage}
              readImage={images.readImage}
              renderMention={(mention) => (
                <EditorReferencePopover mention={mention} node={parentId ?? undefined} />
              )}
            />
          </div>
        </div>

        {lines.length > 0 && <AcceptanceList lines={lines} onChange={setLines} />}

        {live.length > 0 && (
          <div
            role="group"
            aria-label={msg("交给谁")}
            className="flex min-w-0 flex-wrap items-center gap-1.5"
          >
            <span className="mr-1 shrink-0 text-[12px] text-text-3">{msg("交给")}</span>
            {live.map((candidate) => {
              const chosen = agent?.id === candidate.id;
              return (
                <button
                  type="button"
                  key={candidate.id}
                  aria-pressed={chosen}
                  onClick={() =>
                    setOwner({
                      assignment: chosen ? null : { kind: "agent", id: candidate.id },
                      label: chosen ? "" : candidate.name,
                    })
                  }
                  className={cn(
                    "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line-1 pl-1 pr-2.5 text-[12px] text-text-2 transition-colors hover:bg-hover",
                    chosen && "bg-tint-purple text-text-1",
                  )}
                >
                  <AgentAvatar agent={candidate} size={20} badge={false} />
                  {candidate.name}
                </button>
              );
            })}
          </div>
        )}

        <div className="grid min-w-0 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2">
          <ParentSelect choices={choices} types={types} value={parentId} onChange={setParentId} />
          <Select
            label={msg("状态")}
            allowDeselect={false}
            value={state}
            onChange={(value) => setState(value ?? "")}
            data={(definition?.states ?? ["todo"]).map((value) => ({
              value,
              label: definition?.stateLabels[value] ?? value,
            }))}
          />
          <OwnerPicker
            assignment={owner.assignment}
            agent={owner.assignment?.kind === "agent" ? agent : undefined}
            label={owner.label}
            onChange={setOwner}
            agents={s.agents}
            runtimes={s.runtimes}
          />
        </div>

        <div className="flex min-w-0 items-center gap-2">
          {lines.length === 0 && (
            <Button
              variant="ghost"
              size="xs"
              leftSection={<IconPlus size={13} />}
              onClick={() => setLines([""])}
            >
              {msg("添加一条验收")}
            </Button>
          )}
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-text-3">
            {agent ? msg("创建后 {0} 立即开始", agent.name) : msg("不指定 Agent 时只记下这项任务")}
          </span>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {msg("取消")}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void save()}
            disabled={!valid}
            loading={saving}
          >
            {agent ? msg("创建并派发") : msg("创建")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
