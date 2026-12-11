import { msg } from "../../lib/i18n.js";
import { type ActionCtx, type Actions, turn } from "../types.js";
import { assertAssignmentReceipt } from "./dispatch-receipt.js";

type RunActions = Pick<
  Actions,
  | "dispatch"
  | "stop"
  | "stopRun"
  | "merge"
  | "reject"
  | "setStatus"
  | "say"
  | "openTerminal"
  | "resumeRun"
>;

/** Everything that starts, steers or ends a Run. The task's status follows from it. */
export function runActions({
  host,
  helpers,
  patch,
  run,
  toast,
  data,
  client,
}: ActionCtx): RunActions {
  const dispatch: Actions["dispatch"] = async (id, agentId, options) => {
    // a named Agent is enough — the task may be newer than the view model,
    // as it is when a form creates it and hands it over in one go
    const t = helpers.taskById(id);
    const blocked = t?.dependencies?.filter((d) => !d.fulfilled) ?? [];
    if (blocked.length) {
      toast(msg("等待前置工作：{0}", blocked.map((d) => d.title).join("、")));
      return false;
    }
    const owner = t ? helpers.ownerOf(t) : null;
    const agent = agentId ? helpers.agentById(agentId) : owner?.agent;
    if (!agent) {
      toast(msg("先选一个负责人"));
      return false;
    }
    let started = false;
    await run(
      async () => {
        const receipt = await host.dispatch(
          id,
          agentId ? { kind: "agent", id: agentId } : undefined,
          turn(options),
          data.project?.repoRoot,
        );
        assertAssignmentReceipt(
          receipt,
          id,
          agentId
            ? { kind: "agent", id: agentId }
            : (owner?.assignment ?? { kind: "agent", id: agent.id }),
        );
        // The receipt is authoritative for this click.  Change notifications
        // will keep the cache live afterwards, but an immediate readback makes
        // the new Run and task state visible even when a bridge batches events.
        await Promise.all([
          client.invalidateQueries({ queryKey: ["runs"] }),
          client.invalidateQueries({ queryKey: ["tasks"] }),
          client.invalidateQueries({ queryKey: ["workspaces"] }),
        ]);
        started = true;
        patch({ panel: { kind: "task", id, tab: "chat" } });
      },
      msg("已派给 {0}", !agentId && owner?.label ? owner.label : agent.name),
    );
    return started;
  };
  const stop: Actions["stop"] = (id) => {
    const runId = helpers.taskById(id)?.runId;
    if (runId) void run(() => host.stopRun(runId), msg("已停止"));
  };
  const stopRun: Actions["stopRun"] = (runId) => {
    if (runId) void run(() => host.stopRun(runId), msg("已停止"));
  };
  const merge: Actions["merge"] = async (id) => {
    const runId = helpers.taskById(id)?.runId;
    if (!runId) return false;
    let merged = false;
    await run(async () => {
      await host.merge(runId, data.project?.repoRoot);
      merged = true;
    });
    return merged;
  };

  return {
    dispatch,
    stop,
    stopRun,
    merge,
    reject: async (id, reason) => {
      const runId = helpers.taskById(id)?.runId;
      if (!runId) return false;
      let rejected = false;
      await run(async () => {
        await host.reject(runId, reason);
        rejected = true;
      });
      return rejected;
    },
    setStatus: (id, status) => {
      if (!helpers.taskById(id)) return;
      // The project's declared state set does not contain the five status words
      // — this repository's task type declares `draft ready in_progress blocked
      // review done canceled`. The Host is the side that holds the declaration,
      // so it is the Host that turns the status into the state that means it
      // (contracts work-states); the UI states the intent and keeps no second
      // translation of its own.
      void run(() => host.updateTask(id, { status }));
    },
    say: (id, text, options) => {
      const t = helpers.taskById(id);
      if (!t) return;
      const agent = helpers.ownerOf(t).agent;
      const target =
        t.runId && t.runLive
          ? { runId: t.runId }
          : agent
            ? { agentId: agent.id, taskId: id }
            : null;
      if (!target) return toast(msg("先选一个负责人"));
      void run(() => host.say(target, text, turn(options)));
    },
    resumeRun: (id) => {
      const runId = helpers.taskById(id)?.runId;
      if (!runId) return;
      if (!host.resumeRun) return toast(msg("这个 Host 不支持续跑"));
      // the task's status and its live run show the result in place (no success toast)
      void run(() => host.resumeRun!(runId));
    },
    openTerminal: (id) => {
      const runId = helpers.taskById(id)?.runId;
      if (!runId) return toast(msg("这个任务还没有工作区"));
      void run(() => host.openInTerminal(runId));
    },
  };
}
