import type { Agent as HostAgent } from "@align/contracts";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { toAgents } from "../host/vm.js";
import { AgentAvatar } from "./agent-avatar.js";
import { ProviderMark } from "./brand.js";

const agent: HostAgent = {
  id: "reviewer",
  name: "Reviewer",
  provider: "opencode",
  runtime: "acp:cursor",
  model: "auto",
  instructions: "",
  isolation: "shared",
  effort: "",
  archived: false,
};

describe("CLI identity", () => {
  it("keeps an ACP agent's actual CLI name and accessible badge through the view model", () => {
    const [view] = toAgents([agent], [], [{ id: "acp:cursor", name: "Cursor Agent" }]);
    render(<AgentAvatar agent={view} />);
    expect(view?.providerName).toBe("Cursor Agent");
    expect(screen.getByRole("img", { name: "Cursor" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "OpenCode" })).toBeNull();
  });

  it("uses an honest unknown identity and preserves a known product across protocols", () => {
    const [view] = toAgents([{ ...agent, runtime: "acp:local-reviewer" }], []);
    const { rerender } = render(<ProviderMark provider="opencode" runtime={view!.runtime} />);
    expect(view?.providerName).toBe("acp:local-reviewer");
    expect(screen.getByRole("img", { name: "acp:local-reviewer" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "OpenCode" })).toBeNull();
    rerender(<ProviderMark provider="opencode" runtime="oneshot:codex" />);
    expect(screen.getByRole("img", { name: "Codex" })).toBeTruthy();
  });
});
