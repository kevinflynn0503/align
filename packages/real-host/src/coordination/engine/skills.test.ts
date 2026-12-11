import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { readDaemonTasks } from "../../daemon/fake-daemon.fixture.js";
import type { DaemonTask } from "../../daemon/protocol.js";
import {
  type Bench,
  makeBench,
  openHost,
  runDirFor,
  taskStatus,
  waitFor,
  git,
} from "./host.fixture.js";

/**
 * Skills, MCP and the role prompt travel with the turn (kernel-audit.md §7):
 * the daemon task carries them inline and the Host writes none of them into
 * the repository, the worktree or the Run directory.
 */

const USER_AGENTS_MD = "# House rules\n\nRun the linter before you finish.\n";

let bench: Bench;
beforeEach(() => {
  bench = makeBench({ "AGENTS.md": USER_AGENTS_MD });
});
afterEach(() => bench.dispose());

it("hands skills, the align MCP server and the role prompt to the daemon and writes no files", async () => {
  const host = await openHost(bench);
  const selected = ".agents/skills/review";
  mkdirSync(join(bench.repo, selected), { recursive: true });
  writeFileSync(
    join(bench.repo, selected, "SKILL.md"),
    "---\nname: review\ndescription: Review changes\n---\nInspect the selected review evidence.\n",
  );
  await host.saveAgent({
    ...(await host.agents())[0]!,
    skills: [selected],
    instructions: "Be brief.",
  });
  const task = await host.createTask({ title: "写文件", areaId: "core" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");

  const task0 = (readDaemonTasks(bench.daemonLog) as unknown as DaemonTask[]).find(
    (t) => t.project_resources[0]?.resource_ref.execution_mode === "worktree",
  )!;
  const skills = new Map(task0.agent.skills.map((skill) => [skill.name, skill]));
  expect(skills.get("review")?.content).toContain("Inspect the selected review evidence.");
  expect(skills.get("align")?.files[0]?.content).toContain("align task done");
  expect(skills.has("align-channel-worker")).toBe(true);
  expect(Object.keys(task0.agent.mcp_config?.mcpServers ?? {})).toContain("align");
  expect(task0.agent.instructions).toContain("Be brief.");

  expect(existsSync(join(runDirFor(bench, run.id), "skills"))).toBe(false);
  expect(readFileSync(join(bench.repo, "AGENTS.md"), "utf8")).toBe(USER_AGENTS_MD);
  const workspace = (await host.workspaces()).find((w) => w.taskId === task.id)!;
  const review = (await host.reviews()).find((r) => r.runId === run.id)!;
  expect(review.files.map((f) => f.path)).toEqual(["agent-output.txt"]);
  expect(git(bench.repo, "show", `${workspace.branch}:AGENTS.md`)).toBe(USER_AGENTS_MD);
  await host.close();
});
