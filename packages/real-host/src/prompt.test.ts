import type { Agent, Area, Project, Task } from "@align/contracts";
import { describe, expect, it } from "vitest";

import { chatPrompt, dispatchPrompt, proposalPrompt } from "./coordination/prompt.js";

/**
 * The prompts are the Host's own words to the agent, so under `language: "en"`
 * they must not contain a single CJK character — every fixture here is ASCII
 * so any CJK left over can only come from the template.
 */

const CJK = /[\u4e00-\u9fff]/;

const project = (language: Project["language"]): Project => ({
  id: "demo",
  name: "demo",
  repoRoot: "/repo",
  checks: ["pnpm test", "pnpm lint"],
  defaultProvider: "codex",
  coordinatorId: null,
  language,
});

const agent: Agent = {
  id: "ada",
  name: "Ada",
  provider: "codex",
  model: "",
  instructions: "Only touch files under src.",
  isolation: "worktree",
  effort: "",
  archived: false,
};

const areas: Area[] = [
  {
    id: "core",
    title: "Core",
    parentId: null,
    owner: { kind: "agent", id: "ada" },
    paths: ["src/**"],
    dir: "core",
    summary: "",
    docs: [],
  },
];

const task: Task = {
  id: "t-1",
  title: "Write the file",
  areaId: "core",
  parentId: null,
  status: "todo",
  assignee: null,
  acceptance: "agent-output.txt exists",
  createdAt: "",
  updatedAt: "",
};

const input = (language: Project["language"]) => ({
  project: project(language),
  task,
  agent,
  areaChain: areas,
  context: [{ path: ".work/modules/core.md", content: "# Core\n\nMain code." }],
  followUp: "Also add a comment.",
});

describe("dispatchPrompt", () => {
  it("is written entirely in English under language: en", () => {
    const prompt = dispatchPrompt(input("en"));
    expect(prompt).not.toMatch(CJK);
    expect(prompt).toContain("# Your role\nOnly touch files under src.");
    expect(prompt).toContain("# Task\n**Write the file**\nNode: Core");
    expect(prompt).toContain("Acceptance criteria:\nagent-output.txt exists");
    expect(prompt).toContain("# Node context and registered documents");
    expect(prompt).toContain("# Scope of changes\nPrefer to change only these paths:\n- src/**");
    expect(prompt).toContain("Before finishing, run `pnpm test`, `pnpm lint`; all must pass.");
    expect(prompt).toContain("align task ask --question");
    expect(prompt).toContain("align task done --summary");
    expect(prompt).toContain("board_post");
    expect(prompt).toContain("align board post --json");
    // The decisions file is the Host's: the Run is pointed at the command, and
    // told not to write `.work/` itself (D-1 in `.work/project/cleanup.md` §7.1).
    expect(prompt).toContain("align task decision");
    expect(prompt).toContain("do not write the project files under .work/ yourself");
    expect(prompt).not.toContain("decisions file (.work/decisions/<node-id>.md)");
    expect(prompt).toContain("# Follow-up\nAlso add a comment.");
  });

  it("keeps the Chinese headings under language: zh", () => {
    const prompt = dispatchPrompt(input("zh"));
    expect(prompt).toContain("# 你的角色");
    expect(prompt).toContain("# 任务");
    expect(prompt).toContain("# 节点上下文与注册文档（从根到叶，越靠后越具体）");
    expect(prompt).toContain("# 允许改动的范围");
    expect(prompt).toContain("# 完成标准");
    expect(prompt).toContain("完成前运行：`pnpm test`、`pnpm lint`，全部通过。");
    expect(prompt).toContain("`align task progress");
    expect(prompt).toContain("# 追加说明");
  });

  it("points the agent at the align blackboard rather than peer task_send or sub-agent tools", () => {
    for (const language of ["zh", "en"] as const) {
      const prompt = dispatchPrompt(input(language));
      expect(prompt).toContain("board_read");
      expect(prompt).toContain("board_claim");
      expect(prompt).toContain("board_post");
      expect(prompt).toContain("align board post --json");
      expect(prompt).not.toContain("align task send");
      expect(prompt).not.toContain("task_note");
    }
  });

  it("says the same things in both languages, section for section", () => {
    const sections = (language: Project["language"]) =>
      dispatchPrompt(input(language))
        .split("\n\n")
        .filter((s) => s.startsWith("# ")).length;
    expect(sections("en")).toBe(sections("zh"));
  });
});

describe("proposalPrompt and chatPrompt", () => {
  it("follow the project language too", () => {
    const en = proposalPrompt(project("en"), "focus on auth first");
    expect(en).not.toMatch(CJK);
    expect(en).toContain("work tree");
    expect(en).toContain("focus on auth first");
    // The proposal goes back through the tool, never as a JSON reply.
    expect(en).toContain("plan_propose");
    expect(en).not.toContain("```");
    expect(proposalPrompt(project("zh"), "")).toContain("工作树");

    expect(chatPrompt(agent, "hello", "en")).toBe(
      "# Your role\nOnly touch files under src.\n\nhello",
    );
    expect(chatPrompt(agent, "hello", "zh")).toContain("# 你的角色");
    expect(chatPrompt({ ...agent, instructions: "" }, "hello", "en")).toBe("hello");
  });
});
