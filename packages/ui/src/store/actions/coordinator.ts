import { msg } from "../../lib/i18n.js";
import { type ActionCtx, type Actions, turn } from "../types.js";

type CoordinatorActions = Pick<
  Actions,
  | "askCoordinator"
  | "askCreatorAgent"
  | "acceptPlan"
  | "resolve"
  | "revertChange"
  | "updateUnderstanding"
>;

/** Talking to the coordinator, and answering whatever the agents have asked. */
export function coordinatorActions(ctx: ActionCtx): CoordinatorActions {
  const { host, data, helpers, raw, run, toast } = ctx;
  // the receiver is the project's coordinator, or failing that the one Agent in that role
  const named = helpers.agentById(data.project?.coordinatorId);
  const coordinatorId =
    (named?.archived ? undefined : named?.id) ??
    data.agents.find((a) => !a.archived && a.role === "coordinator")?.id ??
    null;

  /**
   * The coordinator screen is its ordinary conversation (32 §8.2, §12.1): a
   * sentence goes to it as a chat turn. The coordinator answers a question
   * directly and proposes a plan only when asked to plan.
   */
  const askCoordinator: Actions["askCoordinator"] = async (text, options, onError) => {
    if (!coordinatorId) {
      const message = msg("还没有总负责 Agent，先在 Agent 页新建一个");
      toast(message);
      onError?.(message);
      return false;
    }
    let sent = false;
    let failure: string | null = null;
    await run(async () => {
      try {
        await host.say({ agentId: coordinatorId }, text, turn(options));
        sent = true;
      } catch (error) {
        failure = error instanceof Error && error.message ? error.message : msg("操作失败");
        throw error;
      }
    });
    if (!sent && failure) onError?.(failure);
    return sent;
  };
  /** A Creator request is an ordinary coordinator turn; its app-creator skill does the rest. */
  const askCreatorAgent: Actions["askCreatorAgent"] = (prompt) => askCoordinator(prompt);
  const acceptPlan: Actions["acceptPlan"] = async (inboxId) => {
    const item = raw.inbox.find((i) => i.id === inboxId);
    if (!item || item.kind !== "proposal") return false;
    let accepted = false;
    await run(async () => {
      await host.acceptProposal(inboxId, item.proposal);
      accepted = true;
    });
    return accepted;
  };

  return {
    askCoordinator,
    askCreatorAgent,
    acceptPlan,
    revertChange: async (changeId) => {
      if (!host.revertAlignChange) {
        toast(msg("这个 Host 不支持撤销"));
        return false;
      }
      let reverted = false;
      await run(async () => {
        await host.revertAlignChange!(changeId);
        reverted = true;
      });
      return reverted;
    },
    updateUnderstanding: (areaId, section, text) => {
      if (!host.updateUnderstanding) return toast(msg("这个 Host 不支持共同理解"));
      void run(() => host.updateUnderstanding!(areaId, section, text, "human"));
    },
    resolve: async (id, answer) => {
      const item = raw.inbox.find((i) => i.id === id);
      if (!item) return false;
      if (item.kind === "proposal" && answer === "accept") return acceptPlan(id);
      let resolved = false;
      await run(async () => {
        await host.resolveInbox(id, answer);
        resolved = true;
      });
      return resolved;
    },
  };
}
