import { COMMANDS, renderAlignSkill } from "@align/contracts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { ProjectContentFiles } from "../../../work/project-content.js";
import { WorkflowFiles } from "../../../work/workflow.js";
import { type Bench, makeBench, openHost } from "../../engine/host.fixture.js";
import { createRegistry } from "./index.js";
import {
  appendDecision,
  decisionEntry,
  decisionsFileFor,
  handleTaskDecision,
} from "./decisions.js";
import { CommandError, type CommandContext, type HostCallbacks } from "../registry.js";

/*
 * D-1. Two sides disagreed about who owns `.work/decisions/<node id>.md`: the
 * Run's prompt told it to append the file with its own write tools, while
 * `WorkflowFiles.gitManagedPaths` lists the directory as managed and
 * `engine/verification.ts` refuses a worktree candidate that touched a managed
 * path. The decision: the Host owns it, and a Run gets in through
 * `align task decision`. These tests hold both halves of that decision in
 * place — the command exists and writes through the Host's compare-and-set, and
 * the gate still refuses a Run that writes the file itself.
 */

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

const ctxFor = (host: Partial<HostCallbacks>, taskId: string | null): CommandContext =>
  ({
    runId: "run-1",
    agentId: "ada",
    taskId,
    agentName: "Ada",
    language: "zh",
    project: null,
    deps: { host: host as HostCallbacks },
  }) as unknown as CommandContext;

it("is registered in the task family", () => {
  // This is the one assertion that needs `@align/contracts` rebuilt: consumers
  // resolve that package through its `dist/`, and `task.decision` is new in its
  // source. Until the rebuild the descriptor is absent, the registry cannot
  // carry the command, and this fails on purpose — the prompt names a command
  // the CLI would not offer.
  const descriptor = COMMANDS.find((command) => command.name === "task.decision");
  expect(descriptor?.mcpName).toBe("task_decision");
  expect(createRegistry().commands.map((c) => c.descriptor.name)).toContain("task.decision");
});

it("sends the Run's own task to the Host and answers with the file it wrote", async () => {
  const calls: (readonly [string | null, string])[] = [];
  const result = await handleTaskDecision(
    ctxFor(
      {
        appendDecision: async (taskId, text) => {
          calls.push([taskId, text]);
          return { path: ".work/decisions/core.md" };
        },
      },
      "t-1",
    ),
    { text: "改用 worktree 隔离" },
  );
  expect(calls).toEqual([["t-1", "改用 worktree 隔离"]]);
  expect(result).toEqual({ ok: true, path: ".work/decisions/core.md" });
});

it("refuses rather than falls back to a raw write when the Host keeps no decisions", async () => {
  await expect(handleTaskDecision(ctxFor({}, "t-1"), { text: "无处可写" })).rejects.toMatchObject({
    code: "unsupported",
  });
  await expect(
    handleTaskDecision(ctxFor({ appendDecision: async () => ({ path: "p" }) }, null), {}),
  ).rejects.toBeInstanceOf(CommandError);
});

it("keeps both decisions when two writers append at the same time", async () => {
  const content = new ProjectContentFiles(bench.repo);
  const path = decisionsFileFor("core");

  // Two Runs reaching a stop point together, or a Run and the conclusion
  // adoption path. Both read the same bytes; neither may be dropped.
  await Promise.all([
    appendDecision(content, path, "决定一：先收数据安全"),
    appendDecision(content, path, "决定二：门禁后置"),
  ]);

  const body = await readFile(join(bench.repo, path), "utf8");
  expect(body).toContain("决定一：先收数据安全");
  expect(body).toContain("决定二：门禁后置");
  expect(body.startsWith("# 决策")).toBe(true);
  expect(body.match(/^## 决定$/gm)).toHaveLength(2);
});

it("merges onto a writer outside this process instead of overwriting it", async () => {
  const content = new ProjectContentFiles(bench.repo);
  const path = decisionsFileFor(null);
  await appendDecision(content, path, "第一条");

  // The conclusion-adoption path writes the same file with its own compare.
  const before = await content.read(path);
  await content.write(path, `${before}\n## 采纳结论\n\n人采纳的结论\n`, before);

  await appendDecision(content, path, "第二条");
  const body = await readFile(join(bench.repo, path), "utf8");
  expect(body).toContain("人采纳的结论");
  expect(body).toContain("第一条");
  expect(body).toContain("第二条");
});

it("still refuses a Run that wrote the decisions file itself", async () => {
  // The other half of the ownership decision. If `.work/decisions` ever leaves
  // the managed set, the raw-write instruction becomes legal again and this
  // test is the one that has to be revisited.
  await openHost(bench);
  const managed = await new WorkflowFiles(bench.repo).gitManagedPaths();
  expect(managed).toContain(".work/decisions");
});

it("no longer tells the Run to write the decisions file with its own tools", async () => {
  const templates = await Promise.all(
    ["runtime.md", "runtime.en.md"].map((name) =>
      readFile(join(import.meta.dirname, "..", "..", "prompt", name), "utf8"),
    ),
  );
  for (const template of templates) {
    expect(template).toContain("align task decision");
    // The path still appears — as what the command writes, not as an instruction.
    expect(template).toContain("{{nodeDecisionsPath}}");
    expect(template).not.toMatch(/^- (Write|写到) `\{\{nodeDecisionsPath\}\}`/m);
  }
  // The role prompt and the skill file said the same thing in their own words.
  const prompt = await readFile(join(import.meta.dirname, "..", "..", "prompt.ts"), "utf8");
  const skill = (["zh", "en"] as const)
    .map((lang) => renderAlignSkill(lang, "").skillMd)
    .join("\n");
  for (const source of [prompt, skill]) {
    expect(source).toContain("align task decision");
    expect(source).not.toContain(".work/decisions/<节点 id>.md");
    expect(source).not.toContain(".work/decisions/<node-id>.md");
  }
});

it("renders one readable file from an empty start", () => {
  expect(decisionEntry(null, " 决定 ")).toBe("# 决策\n\n## 决定\n\n决定\n");
  expect(decisionEntry("# 决策\n\n## 决定\n\n甲\n", "乙")).toBe(
    "# 决策\n\n## 决定\n\n甲\n\n## 决定\n\n乙\n",
  );
  expect(decisionsFileFor(null)).toBe(".work/decisions/project.md");
  expect(decisionsFileFor("core")).toBe(".work/decisions/core.md");
});
