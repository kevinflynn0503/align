import { agentAssignee } from "@align/contracts";
import { msg } from "../../lib/i18n.js";
import type { TaskPatch } from "@align/contracts";
import type { ActionCtx, Actions } from "../types.js";
import { assertAssignmentReceipt } from "./dispatch-receipt.js";

type TaskActions = Pick<
  Actions,
  | "assign"
  | "createTask"
  | "updateTask"
  | "moveTask"
  | "deleteTask"
  | "addSubtask"
  | "copy"
  | "dispatchNode"
  | "pendingUnder"
>;

/** Creating a task and editing the task object itself, plus the one bulk action a node row offers. */
export function taskActions({
  host,
  data,
  helpers,
  raw,
  ui,
  afterDelete,
  run,
  toast,
  client,
}: ActionCtx): TaskActions {
  /** Every node in the subtree rooted at `nodeId`, itself included. */
  const subtree = (nodeId: string): Set<string> => {
    const ids = new Set([nodeId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of data.nodes)
        if (n.parent && ids.has(n.parent) && !ids.has(n.id)) {
          ids.add(n.id);
          grew = true;
        }
    }
    return ids;
  };
  const pendingUnder: Actions["pendingUnder"] = (nodeId) => {
    const ids = subtree(nodeId);
    return data.tasks.filter(
      (t) => t.status === "todo" && !t.dependencies?.some((d) => !d.fulfilled) && ids.has(t.node),
    );
  };

  return {
    pendingUnder,
    dispatchNode: async (nodeId) => {
      const pending = pendingUnder(nodeId);
      if (!pending.length) return toast(msg("这个节点下没有待派发的任务"));
      // Sequential on purpose: an Agent may only run one task at a time, and a
      // refusal on one task must not cancel the rest.
      let sent = 0;
      let skipped = 0;
      for (const t of pending) {
        const owner = helpers.ownerOf(t);
        const agent = owner.agent;
        if (!agent) {
          skipped += 1;
          continue;
        }
        try {
          const receipt = await host.dispatch(t.id, undefined, undefined, data.project?.repoRoot);
          assertAssignmentReceipt(
            receipt,
            t.id,
            owner.assignment ?? { kind: "agent", id: agent.id },
          );
          sent += 1;
        } catch {
          skipped += 1;
        }
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: ["runs"] }),
        client.invalidateQueries({ queryKey: ["tasks"] }),
        client.invalidateQueries({ queryKey: ["workspaces"] }),
      ]);
      toast(
        skipped ? msg("已派发 {0} 个，跳过 {1} 个", sent, skipped) : msg("已派发 {0} 个", sent),
      );
    },
    assign: (id, agentId) =>
      void run(async () => {
        await host.updateTask(id, {
          assignee: agentAssignee(agentId),
          ownerLabel: agentId ? (helpers.agentById(agentId)?.name ?? "") : "",
        });
      }),
    createTask: async (input) => {
      // the place is a node, or a task the new one hangs under
      const parentTask = helpers.taskById(input.node);
      const from = ui.newTaskFrom;
      let created: string | null = null;
      await run(async () => {
        const t = await host.createTask({
          title: input.title,
          areaId: parentTask ? parentTask.node : input.node,
          parentId: parentTask ? parentTask.id : null,
          acceptance: input.acceptance ?? "",
          ...(input.goal !== undefined ? { goal: input.goal } : {}),
          assignee: input.assignee ?? null,
          ...(input.workType !== undefined ? { workType: input.workType } : {}),
          ...(input.workState !== undefined ? { workState: input.workState } : {}),
          ...(input.ownerLabel !== undefined ? { ownerLabel: input.ownerLabel } : {}),
        });
        // a task born from a margin note keeps the link back to it
        const note = from ? raw.annotations.find((a) => a.id === from) : undefined;
        if (note) await host.saveAnnotation({ ...note, taskId: t.id }, data.project?.repoRoot);
        await client.invalidateQueries();
        created = t.id;
      });
      return created;
    },
    updateTask: async (id, p) => {
      const hp: { -readonly [K in keyof TaskPatch]: TaskPatch[K] } = {};
      if (p.title !== undefined) hp.title = p.title;
      if (p.acceptance !== undefined) hp.acceptance = p.acceptance;
      if (p.goal !== undefined) hp.goal = p.goal;
      if (p.node !== undefined) {
        hp.areaId = p.node;
        hp.parentId = null;
      }
      if (p.assignee !== undefined) hp.assignee = p.assignee;
      if (p.parent !== undefined) hp.parentId = p.parent;
      if (p.workState !== undefined) hp.workState = p.workState;
      if (p.ownerLabel !== undefined) hp.ownerLabel = p.ownerLabel;
      let saved = false;
      await run(async () => {
        await host.updateTask(id, hp, data.project?.repoRoot);
        await client.invalidateQueries();
        saved = true;
      });
      return saved;
    },
    moveTask: (id, nodeId) => {
      const t = helpers.taskById(id);
      const n = helpers.nodeById(nodeId);
      const parentTask = helpers.taskById(nodeId);
      if (!t || (!n && !parentTask)) return;
      if ((t.parent ?? t.node) === nodeId) return;
      void run(
        async () => {
          await host.updateTask(id, {
            areaId: n?.id ?? parentTask!.node,
            parentId: n ? null : nodeId,
          });
          await client.invalidateQueries();
        },
        msg("已移到「{0}」", n?.title ?? parentTask!.title),
      );
    },
    deleteTask: (id, options) =>
      void run(async () => {
        await host.deleteTask(id, options);
        await client.invalidateQueries();
        afterDelete();
      }),
    addSubtask: (parentId, title) => {
      const parent = helpers.taskById(parentId);
      if (!parent) return;
      void run(async () => {
        await host.createTask({ title, areaId: parent.node, parentId, acceptance: "" });
        await client.invalidateQueries();
      });
    },
    copy: (text) => {
      void navigator.clipboard?.writeText(text).then(
        () => toast(msg("已复制")),
        () => toast(msg("复制失败")),
      );
    },
  };
}
