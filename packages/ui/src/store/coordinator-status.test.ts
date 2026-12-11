import { describe, expect, it } from "vitest";

import { coordinatorStatusText } from "../host/vm-coordinator.js";

describe("coordinator status feedback", () => {
  it("explains a failed or interrupted turn so sending never looks ignored", () => {
    expect(coordinatorStatusText("failed", "CLI unavailable", false)).toContain("CLI unavailable");
    expect(coordinatorStatusText("failed", "连接已断开", true)).toContain("连接已断开");
    expect(coordinatorStatusText("interrupted", undefined, false)).toContain("中断");
  });

  it("only reports an empty successful turn when no reply was recorded", () => {
    expect(coordinatorStatusText("done", undefined, false)).toContain("没有返回内容");
    expect(coordinatorStatusText("done", undefined, true)).toBeNull();
  });
});
