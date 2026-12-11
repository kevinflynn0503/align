import { describe, expect, it } from "vitest";

import { productCliGroups } from "../../components/runtime-lines.js";
import type { Runtime } from "../../data/model.js";
import { cliIdentity } from "../../lib/cli-identity.js";
import { effortsForModel, modelIdsForRuntime, serviceTiersForModel } from "./model-options.js";

const runtimeFixture = (over: Partial<Runtime> = {}): Runtime => ({
  id: "codex",
  key: "codex",
  name: "Codex",
  kind: "sidecar",
  status: "ready",
  models: ["gpt-6.2-sol", "gemini-4-neon-high"],
  modelCatalog: [
    {
      id: "gpt-6.2-sol",
      label: "GPT-6.2 Sol",
      default: true,
      efforts: ["low", "medium", "high", "xhigh"],
      defaultEffort: "medium",
      serviceTiers: [
        { id: "standard", name: "Standard" },
        { id: "fast", name: "Fast", description: "Priority speed" },
      ],
    },
    {
      id: "gemini-4-neon-high",
      label: "Gemini 4 Neon High",
    },
  ],
  efforts: ["low", "medium", "high", "xhigh"],
  ...over,
});

describe("Multica model catalog and Antigravity identity", () => {
  it("resolves per-model efforts and service tiers and hides them when absent", () => {
    const rt = runtimeFixture();
    expect(modelIdsForRuntime(rt)).toEqual(["gpt-6.2-sol", "gemini-4-neon-high"]);
    expect(effortsForModel(rt, "")).toEqual(["low", "medium", "high", "xhigh"]);
    expect(effortsForModel(rt, "gpt-6.2-sol")).toEqual(["low", "medium", "high", "xhigh"]);
    expect(effortsForModel(rt, "gemini-4-neon-high")).toEqual([]);
    expect(effortsForModel(rt, "custom/model")).toEqual(["low", "medium", "high", "xhigh"]);
    expect(serviceTiersForModel(rt, "").map((t) => t.id)).toEqual(["standard", "fast"]);
    expect(serviceTiersForModel(rt, "gemini-4-neon-high")).toEqual([]);
  });

  it("recognizes Antigravity (agy) as a first-class CLI group", () => {
    expect(cliIdentity("antigravity")).toEqual({
      family: "antigravity",
      key: "antigravity",
      name: "Antigravity",
    });
    expect(cliIdentity("agy").name).toBe("Antigravity");
    const groups = productCliGroups([
      runtimeFixture({ id: "acp:opencode", key: "opencode", name: "OpenCode", kind: "acp" }),
      runtimeFixture({ id: "antigravity", key: "antigravity", name: "Antigravity" }),
      runtimeFixture({ id: "codex", key: "codex", name: "Codex" }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["codex", "antigravity", "opencode"]);
  });
});
