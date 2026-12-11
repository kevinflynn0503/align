import { describe, expect, it } from "vitest";

import { providerForRuntime, runtimeIdOf } from "./runtimes.js";

/* The migration table of 32 §6.1: `provider` ⇄ `runtime` stay consistent both ways. */

describe("runtime ids", () => {
  it("derives the runtime from provider for agents written before the field existed", () => {
    expect(runtimeIdOf({ provider: "claude-code" })).toBe("claude");
    expect(runtimeIdOf({ provider: "codex" })).toBe("codex");
    expect(runtimeIdOf({ provider: "opencode" })).toBe("acp:opencode");
  });

  it("lets an explicit runtime win over the provider", () => {
    expect(runtimeIdOf({ provider: "opencode", runtime: "acp:cursor" })).toBe("acp:cursor");
    expect(runtimeIdOf({ provider: "codex", runtime: "  " })).toBe("codex");
  });

  it("round-trips every derived runtime back to its provider", () => {
    for (const provider of ["claude-code", "codex", "opencode"] as const)
      expect(providerForRuntime(runtimeIdOf({ provider }))).toBe(provider);
    expect(providerForRuntime("oneshot:codex")).toBe("codex");
    expect(providerForRuntime("oneshot:claude-code")).toBe("claude-code");
    // any other ACP / one-shot CLI is "not native": the compatibility placeholder
    expect(providerForRuntime("acp:kimi")).toBe("opencode");
    expect(providerForRuntime("oneshot:pi")).toBe("opencode");
  });
});
