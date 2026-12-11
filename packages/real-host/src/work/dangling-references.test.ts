import { describe, expect, it } from "vitest";

import { dropDanglingReferences, type WorkflowState } from "./workflow-store.js";

const state = (): WorkflowState =>
  ({
    nodes: [
      { id: "root", inputs: ["kept"], outputs: [], affects: [] },
      { id: "ui", inputs: ["kept", "gone"], outputs: ["gone"], affects: ["root", "lost"] },
    ],
    contextItems: [{ id: "kept" }],
  }) as unknown as WorkflowState;

describe("dropDanglingReferences", () => {
  it("drops references to missing context and work, keeps the rest, and says what it dropped", () => {
    const s = state();
    const dropped = dropDanglingReferences(s);
    expect(s.nodes[1]).toMatchObject({ inputs: ["kept"], outputs: [], affects: ["root"] });
    expect(s.nodes[0]).toMatchObject({ inputs: ["kept"] });
    expect(dropped).toHaveLength(3);
    expect(dropped.join("\n")).toContain("ui.inputs → gone");
  });

  it("changes nothing when every reference resolves", () => {
    const s = state();
    s.nodes[1] = { id: "ui", inputs: ["kept"], outputs: [], affects: ["root"] };
    expect(dropDanglingReferences(s)).toEqual([]);
  });
});
