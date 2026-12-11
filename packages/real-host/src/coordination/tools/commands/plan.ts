import { hostText } from "@align/contracts";

import { ProposalRejected } from "../../proposal.js";
import { CommandError, defineCommand, optionalStr, type Command } from "../registry.js";

/** The CLI hands a list over as one JSON string; MCP hands the list itself. */
function listArg(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

/**
 * `plan.propose`: any run may hand the person a plan to review. The candidate
 * goes to the Inbox exactly as `acceptProposal` expects it; nothing is written
 * to the work tree until a person accepts. Creating areas and tasks directly
 * stays available alongside it.
 */
const planPropose = defineCommand({
  name: "plan.propose",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const submit = ctx.deps.host.submitProposal;
    if (!submit || !ctx.runId)
      throw new CommandError("unsupported", text.errors.unsupportedHere, text.hints.notConnected);
    try {
      const { inboxItemId } = await submit(ctx.runId, {
        areas: listArg(args.areas),
        tasks: listArg(args.tasks),
        summary: optionalStr(args.summary),
      });
      return {
        ok: true,
        inboxItemId,
        next:
          ctx.language === "en"
            ? "The proposal is waiting for the person. Now tell them in one or two plain sentences what you proposed and why; do not repeat it as JSON."
            : "提案已进入待处理，等人确认。现在用一两句话告诉人你提议了什么、为什么；不要再用 JSON 复述。",
      };
    } catch (error) {
      if (error instanceof ProposalRejected)
        throw new CommandError(
          "bad_proposal",
          error.message,
          ctx.language === "en"
            ? "Fix the proposal and call plan_propose again."
            : "修改后重新调用 plan_propose。",
        );
      throw error;
    }
  },
});

export const planCommands: readonly Command[] = [planPropose];
