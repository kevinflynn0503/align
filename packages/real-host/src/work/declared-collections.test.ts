import { describe, expect, it } from "vitest";

import { definitionViews } from "./template-definition.js";
import { WorkflowStore } from "./workflow-store.js";

describe("loading a hand-written .work", () => {
  it("opens this repository, registering the feedback collection its definition declares", async () => {
    const root = new URL("../../../../", import.meta.url).pathname;
    const state = await new WorkflowStore(root).read();
    expect(() => definitionViews(state)).not.toThrow();
  });
});
