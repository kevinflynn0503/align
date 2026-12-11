import { expect, it } from "vitest";

import type { Runtime } from "../data/model.js";
import { rankedRuntimes, recommendFrontDesk } from "./front-desk.js";

const runtime = (id: string, status: Runtime["status"], models = ["new", "old"]): Runtime => ({
  id,
  key: id,
  name: id,
  kind: "sidecar",
  status,
  models,
  efforts: ["low", "medium", "high"],
});

it("recommends the strongest CLI that is installed and signed in, at its newest model", () => {
  const list = [
    runtime("acp:opencode", "ready"),
    runtime("claude", "unauthenticated"),
    runtime("codex", "ready"),
  ];
  expect(rankedRuntimes(list).map((r) => r.id)).toEqual(["codex", "acp:opencode"]);
  expect(recommendFrontDesk(list)).toEqual({ runtime: "codex", model: "new", effort: "medium" });
});

it("recommends nothing when no CLI can be used", () => {
  expect(recommendFrontDesk([runtime("claude", "missing")])).toBeNull();
});
