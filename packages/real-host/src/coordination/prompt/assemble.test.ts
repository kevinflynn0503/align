import { chatPrompt } from "../prompt.js";
import { describe, expect, it } from "vitest";

import { assemblePrompt, renderRuntime, type RuntimeFacts } from "./assemble.js";

const CJK = /[\u4e00-\u9fff]/;

const runtime: RuntimeFacts = {
  taskId: "t-42",
  workspace: "/repo/.align-worktrees/ada",
  commandFamilies: ["task", "area", "file"],
  nodeDecisionsPath: ".work/decisions/core.md",
};

const input = (lang: "zh" | "en") => ({
  lang,
  runtime,
  agentInstructions: "Only touch files under src.",
  contextFiles: [
    { path: ".work/project/product.md", content: "Root context." },
    { path: ".work/modules/core.md", content: "   " },
    { path: ".work/modules/core-notes.md", content: "Leaf context." },
  ],
  task: {
    title: "Write the file",
    acceptance: "agent-output.txt exists",
    areaPath: "Core",
    paths: ["src/**"],
  },
  followUp: "Also add a comment.",
  checks: ["pnpm test", "pnpm lint"],
});

describe("renderRuntime", () => {
  it("fills every placeholder in both languages", () => {
    for (const lang of ["zh", "en"] as const) {
      const text = renderRuntime(lang, runtime, ["pnpm test", "pnpm lint"]);
      expect(text).not.toMatch(/\{\{/);
      expect(text).toContain("t-42");
      expect(text).toContain("/repo/.align-worktrees/ada");
      expect(text).toContain("task");
      expect(text).toContain("`pnpm test`");
      expect(text).toContain(".work/decisions/core.md");
      expect(text).toContain("align task progress");
      expect(text).toContain("align task ask");
      expect(text).toContain("align task done --summary");
      expect(text).toContain("board_post");
      expect(text).toContain("align board post");
    }
    expect(renderRuntime("en", runtime, ["pnpm test"])).not.toMatch(CJK);
  });
});

describe("assemblePrompt", () => {
  it("puts role instructions in systemPrompt and task/context in firstMessage, root to leaf", () => {
    const { systemPrompt, firstMessage } = assemblePrompt(input("en"));
    const role = chatPrompt(
      {
        id: "a",
        name: "a",
        provider: "codex",
        model: "",
        instructions: "Only touch files under src.",
        isolation: "worktree",
        effort: "",
        archived: false,
      },
      "",
      "en",
    ).trim();
    expect(systemPrompt).toContain(role);
    expect(systemPrompt).toContain("t-42");
    expect(systemPrompt).not.toContain("Write the file");
    expect(firstMessage).not.toContain("Only touch files under src.");
    expect(firstMessage).toContain("Write the file");
    expect(firstMessage).toContain("agent-output.txt exists");
    expect(firstMessage).toContain("Also add a comment.");
    expect(firstMessage).toContain("## .work/project/product.md");
    expect(firstMessage).toContain("## .work/modules/core-notes.md");
    expect(firstMessage).not.toContain("## .work/modules/core.md");
    expect(firstMessage.indexOf("project/product.md")).toBeLessThan(
      firstMessage.indexOf("modules/core-notes.md"),
    );
    expect(systemPrompt).not.toMatch(/\{\{/);
    expect(firstMessage).not.toMatch(CJK);

    const zh = assemblePrompt(input("zh"));
    expect(zh.systemPrompt).toContain("# 你的角色");
    expect(zh.firstMessage).toContain("# 任务");
    expect(zh.firstMessage.indexOf("project/product.md")).toBeLessThan(
      zh.firstMessage.indexOf("modules/core-notes.md"),
    );
  });

  it("adds the coordinator paragraph to the system prompt only for that role", () => {
    const worker = assemblePrompt({ ...input("en"), role: "worker" });
    const coordinator = assemblePrompt({ ...input("en"), role: "coordinator" });
    expect(worker.systemPrompt).not.toContain("align task dispatch");
    expect(coordinator.systemPrompt).toContain("align task dispatch");
    expect(coordinator.systemPrompt).not.toMatch(CJK);
    expect(coordinator.firstMessage).toBe(worker.firstMessage);
    // The role paragraph belongs to section ①, ahead of the Agent's own instructions.
    expect(coordinator.systemPrompt.indexOf("align task dispatch")).toBeLessThan(
      coordinator.systemPrompt.indexOf("Only touch files under src."),
    );
  });
});
