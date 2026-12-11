import { describe, expect, it } from "vitest";

import { MessageProjector } from "./messages.js";

describe("daemon task messages on the timeline", () => {
  it("joins text the daemon flushed in pieces into one message, as Multica's transcript does", () => {
    const projector = new MessageProjector();
    const events = [
      ...projector.project({ seq: 1, type: "text", content: "第一" }),
      ...projector.project({ seq: 2, type: "text", content: "句 BANANA" }),
      ...projector.project({ seq: 3, type: "tool_use", call_id: "c1", tool: "Bash", input: {} }),
      ...projector.project({ seq: 4, type: "text", content: "done" }),
      ...projector.flush(),
    ];
    const messages = events.filter((e) => e.kind === "message").map((e) => e.text);
    expect(messages).toEqual(["第一句 BANANA", "done"]);
    expect(events.map((e) => e.kind)).toEqual(["message", "tool", "message"]);
    expect(projector.text).toBe("第一句 BANANA\n\ndone");
  });

  it("reports a daemon error as an error and keeps a cut-short tool output marked", () => {
    const projector = new MessageProjector();
    const events = [
      ...projector.project({ seq: 1, type: "tool_use", call_id: "c1", tool: "Bash", input: {} }),
      ...projector.project({
        seq: 2,
        type: "tool_result",
        call_id: "c1",
        output: "partial",
        output_truncated: true,
      }),
      ...projector.project({ seq: 3, type: "error", content: "rate limited" }),
    ];
    expect(events.at(1)).toMatchObject({ kind: "tool", output: "partial", outputTruncated: true });
    expect(events.at(2)).toMatchObject({ kind: "error", text: "rate limited" });
  });
});
