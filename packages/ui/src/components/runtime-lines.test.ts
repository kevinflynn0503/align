import { describe, expect, it } from "vitest";

import type { Runtime } from "../data/model.js";
import { firstClassRuntimes, loginCommand, loginHint, productCliGroups } from "./runtime-lines.js";

const runtime = (
  id: string,
  key: string,
  name: string,
  kind: Runtime["kind"],
  status: Runtime["status"],
): Runtime => ({
  id,
  key,
  name,
  kind,
  status,
  models: [],
  efforts: [],
});

describe("product-level CLI grouping", () => {
  const catalog = [
    runtime("codex", "codex", "Codex", "sidecar", "missing"),
    runtime("oneshot:codex", "codex", "Codex One-shot", "oneshot", "ready"),
    runtime("claude", "claude", "Claude Code", "sidecar", "ready"),
    runtime("acp:kiro", "kiro", "Kiro CLI", "sidecar", "ready"),
  ];

  it("shows Codex, Claude and Kiro once while retaining every advanced runtime", () => {
    const groups = productCliGroups(catalog);
    expect(groups.map((group) => group.name)).toEqual(["Claude Code", "Codex", "Kiro"]);
    expect(groups.find((group) => group.key === "codex")?.runtimes.map((item) => item.id)).toEqual([
      "codex",
      "oneshot:codex",
    ]);
    expect(groups.find((group) => group.key === "claude")?.runtimes.map((item) => item.id)).toEqual(
      ["claude"],
    );
    expect(groups.find((group) => group.key === "kiro")?.runtimes.map((item) => item.id)).toEqual([
      "acp:kiro",
    ]);
  });

  it("keeps a failed canonical connection ahead of a ready alternative", () => {
    const primary = firstClassRuntimes([
      runtime("claude", "claude", "Claude Code", "sidecar", "error"),
      runtime("acp:claude", "claude", "Claude ACP", "acp", "ready"),
      runtime("oneshot:claude", "claude", "Claude Batch", "oneshot", "ready"),
    ]);
    expect(primary).toHaveLength(1);
    expect(primary[0]).toMatchObject({ id: "claude", status: "error" });
  });

  it("keeps the interactive choice instead of silently falling back to a ready batch variant", () => {
    const primary = firstClassRuntimes(catalog);
    expect(primary.map((item) => item.id)).toEqual(["claude", "codex", "acp:kiro"]);
    expect(primary.map((item) => item.name)).toEqual(["Claude Code", "Codex", "Kiro"]);
  });

  it("returns terminal login commands for known CLIs and never treats prose messages as commands", () => {
    expect(
      loginHint({
        ...runtime("acp:cursor", "cursor", "Cursor", "acp", "unauthenticated"),
        message: "Not signed in. Please sign in from your terminal.",
      }),
    ).toBe("cursor-agent login");
    expect(
      loginHint({
        ...runtime("acp:custom", "custom", "Custom CLI", "acp", "unauthenticated"),
        message: "Authentication expired: please sign in again.",
      }),
    ).toBeNull();
    expect(loginCommand({ id: "antigravity", key: "antigravity" })).toBe("agy auth login");
  });
});
