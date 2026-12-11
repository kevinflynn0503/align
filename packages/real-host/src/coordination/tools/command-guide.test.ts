import { COMMANDS, renderCommandGuide } from "@align/contracts";
import { describe, expect, it } from "vitest";

import { createRegistry } from "./commands/index.js";

/**
 * `command-guide.md` is the Skill's half of the same table the CLI and MCP
 * render (docs/product/32 §6.3, §7.3): one flat list, the same for every run.
 */

describe("renderCommandGuide", () => {
  it("gives every command a usage line, its description and its arguments", () => {
    const markdown = renderCommandGuide(COMMANDS, "en");
    for (const descriptor of COMMANDS) {
      expect(markdown).toContain(`align ${descriptor.name.split(".").join(" ")}`);
      expect(markdown).toContain(descriptor.describe.en);
      for (const param of descriptor.params) expect(markdown).toContain(param.describe.en);
    }
    expect(markdown).toContain("### `task_send` (CLI: `align task send <taskId> <text> [--wait]");
    expect(markdown).toContain("align task create");
    expect(markdown).toMatch(/^## task$/m);
  });

  it("is written in English for agents whatever the project language", () => {
    expect(renderCommandGuide(COMMANDS, "zh")).toBe(renderCommandGuide(COMMANDS, "en"));
    expect(renderCommandGuide(COMMANDS, "en")).not.toMatch(/[一-鿿]/);
  });

  it("is the same table the registry serves and the MCP tool names come from", () => {
    const registry = createRegistry();
    const served = registry.descriptors();
    const rendered = [
      ...renderCommandGuide(served, "en").matchAll(
        /^### `([a-z0-9_]+)` \(CLI: `align ((?:[a-z]+ ?)+?)(?: [-[<]|`)/gm,
      ),
    ].map((m) => ({ mcpName: m[1]!, name: m[2]!.trim().split(" ").join(".") }));
    expect(rendered.map((r) => r.name)).toEqual(served.map((d) => d.name));
    expect(rendered.map((r) => r.mcpName)).toEqual(served.map((d) => d.mcpName));
    expect(served).toEqual(COMMANDS);
  });
});
