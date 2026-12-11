import { Modal } from "@mantine/core";
import { type ReactNode, useState } from "react";

import { msg } from "../lib/i18n.js";
import { useStore } from "../store.js";

import { Button } from "./primitives.js";

/** One confirmation for anything the person cannot take back. */
export function ConfirmModal({
  opened,
  title,
  children,
  confirmLabel,
  confirmDisabled,
  error,
  onConfirm,
  onClose,
}: {
  opened: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  confirmDisabled?: boolean;
  /** Why the last attempt failed; shown in the dialog, which then stays open. */
  error?: string | null;
  /** A promise that resolves `false` keeps the dialog open so the person can retry. */
  onConfirm: () => unknown;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal opened={opened} onClose={onClose} title={title} centered radius="lg" size={420}>
      <div className="space-y-4 pt-1">
        <div className="space-y-1.5 text-[13px] leading-6 text-text-2">{children}</div>
        {error && (
          <p role="alert" className="text-[12px] text-red">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {msg("取消")}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={confirmDisabled === true}
            loading={busy}
            onClick={() => {
              const pending = onConfirm();
              if (!(pending instanceof Promise)) return onClose();
              setBusy(true);
              void pending
                .then((keep) => keep !== false && onClose())
                .finally(() => setBusy(false));
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export interface DeleteTarget {
  kind: "node" | "task";
  id: string;
  /** A top-level node of the work tree is a channel. */
  channel?: boolean;
}

/** What goes with a node: every node below it and every task hanging off any of them. */
export function useContentsOf(id: string | null) {
  const s = useStore();
  if (!id) return { nodes: 0, tasks: 0 };
  const inside = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of s.nodes)
      if (n.parent && inside.has(n.parent) && !inside.has(n.id)) {
        inside.add(n.id);
        grew = true;
      }
  }
  return { nodes: inside.size - 1, tasks: s.tasks.filter((t) => inside.has(t.node)).length };
}

/** The subtasks under a task, however deep. */
function useSubtasksOf(id: string | null) {
  const s = useStore();
  if (!id) return 0;
  const inside = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of s.tasks)
      if (t.parent && inside.has(t.parent) && !inside.has(t.id)) {
        inside.add(t.id);
        grew = true;
      }
  }
  return inside.size - 1;
}

/** The shared delete confirmation of the work tree: channels, nodes and tasks. */
export function DeleteWorkModal({
  target,
  onClose,
}: {
  target: DeleteTarget | null;
  onClose: () => void;
}) {
  const s = useStore();
  const contents = useContentsOf(target?.kind === "node" ? target.id : null);
  const subtasks = useSubtasksOf(target?.kind === "task" ? target.id : null);
  const title = target
    ? ((target.kind === "task"
        ? s.tasks.find((t) => t.id === target.id)?.title
        : s.nodes.find((n) => n.id === target.id)?.title) ?? target.id)
    : "";
  const heading =
    target?.kind === "task" ? msg("删除任务") : target?.channel ? msg("删除频道") : msg("删除节点");
  return (
    <ConfirmModal
      opened={target !== null}
      title={heading}
      confirmLabel={msg("删除")}
      onConfirm={() => {
        if (!target) return;
        if (target.kind === "task") s.deleteTask(target.id, { withContents: true });
        else void s.deleteNode(target.id);
      }}
      onClose={onClose}
    >
      <p>{msg("将删除「{0}」。", title)}</p>
      {subtasks > 0 && <p>{msg("其中的 {0} 个子任务会一并删除。", subtasks)}</p>}
      {contents.nodes + contents.tasks > 0 && (
        <p>{msg("其中的 {0} 个子节点和 {1} 个任务会一并删除。", contents.nodes, contents.tasks)}</p>
      )}
      <p>{msg("此操作无法撤销。")}</p>
    </ConfirmModal>
  );
}
