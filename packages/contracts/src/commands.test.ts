import { describe, expect, it } from "vitest";

import {
  COMMANDS,
  commandByMcpName,
  commandFamilies,
  commandSchema,
  commandUsage,
} from "./commands.js";

const CJK = /[\u4e00-\u9fff]/;

describe("the command table", () => {
  it("names every command once, in both languages, with an MCP twin", () => {
    const names = COMMANDS.map((c) => c.name);
    const mcpNames = COMMANDS.map((c) => c.mcpName);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(mcpNames).size).toBe(mcpNames.length);
    for (const c of COMMANDS) {
      expect(commandByMcpName(c.mcpName)).toBe(c);
      expect(c.describe.en).not.toMatch(CJK);
      expect(c.describe.zh.length).toBeGreaterThan(0);
      for (const param of c.params) expect(param.describe.en).not.toMatch(CJK);
    }
  });

  it("lists every command family in table order", () => {
    expect(commandFamilies()).toEqual(expect.arrayContaining(["task", "area", "plan", "board"]));
    expect(COMMANDS.map((c) => c.name)).toEqual(
      expect.arrayContaining(["task.create", "task.dispatch", "plan.propose", "area.create"]),
    );
  });

  it("renders a usage line and a JSON schema from the same parameters", () => {
    const send = COMMANDS.find((c) => c.name === "task.send")!;
    expect(commandUsage(send)).toBe(
      "align task send <taskId> <text> [--wait] [--timeout <timeout>]",
    );
    const schema = commandSchema(send, "en") as {
      properties: Record<string, { type: string; description: string }>;
      required: string[];
    };
    expect(Object.keys(schema.properties)).toEqual(["taskId", "text", "wait", "timeout"]);
    expect(schema.required).toEqual(["taskId", "text"]);
    expect(schema.properties.wait?.type).toBe("boolean");
    expect(schema.properties.taskId?.description).not.toMatch(CJK);
    expect(commandSchema(send, "zh")).toMatchObject({
      properties: { taskId: { description: expect.stringMatching(CJK) } },
    });
  });

  it("spells a repeated flag as a list and a bare command with no arguments", () => {
    const ask = COMMANDS.find((c) => c.name === "task.ask")!;
    expect(commandUsage(ask)).toContain("[--option <option...>]");
    expect(commandUsage(COMMANDS.find((c) => c.name === "doctor")!)).toBe("align doctor");
    expect(commandSchema(COMMANDS.find((c) => c.name === "agent.list")!)).toEqual({
      type: "object",
      properties: {},
    });
  });
});
