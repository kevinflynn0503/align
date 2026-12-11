import { parseArgs } from "node:util";
import { verifyParallelConversations } from "./multi-agent-recovery.acceptance.mjs";

const { values } = parseArgs({
  options: {
    binary: { type: "string" },
    model: { type: "string" },
    effort: { type: "string", default: "low" },
  },
});
if (!values.binary || !values.model)
  throw new Error("Pass --binary and --model from the installed CLI probe");
await verifyParallelConversations({ ...values, timeoutMs: 240_000 });
