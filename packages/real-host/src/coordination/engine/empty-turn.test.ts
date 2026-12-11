import type { AgentInput } from "@align/contracts";
import { hostText } from "@align/contracts";
import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { EMPTY_MARKER } from "../../daemon/fake-daemon.fixture.js";
import {
  type Bench,
  makeBench,
  openHost,
  runOf,
  taskStatus,
  waitFor,
  git,
} from "./host.fixture.js";

/*
 * Found on a real OpenCode run (2026-09-06): the model provider refused the
 * call, the CLI ended the turn cleanly with zero tokens, and the Host filed an
 * empty Review. A Run that said, ran and changed nothing is a failure to
 * report, not work to review.
 */

const cc: AgentInput = {
  id: "cc",
  name: "CC",
  provider: "claude-code",
  model: "",
  instructions: "",
  isolation: "worktree",
};

let bench: Bench;

beforeEach(() => {
  bench = makeBench();
  process.env.ALIGN_FAKE_DAEMON_CANNED = "claude";
});

afterEach(async () => {
  delete process.env.ALIGN_FAKE_DAEMON_CANNED;
  await bench.dispose();
});

describe("a turn that produced nothing", () => {
  it("fails without a branch or a review", async () => {
    const host = await openHost(bench, [cc]);
    await host.saveArea({
      id: "core",
      title: "核心",
      parentId: null,
      owner: { kind: "agent", id: "cc" },
      paths: [],
      summary: "",
      docs: [],
    });
    const task = await host.createTask({ title: `写文件 ${EMPTY_MARKER}`, areaId: "core" });
    const run = await host.dispatch(task.id);
    await waitFor(async () => (await runOf(host, run.id))?.outcome === "failed");
    expect((await runOf(host, run.id))?.summary).toBe(hostText("zh").events.emptyTurn);
    expect(await taskStatus(host, task.id)).toBe("todo");
    expect((await host.reviews()).some((r) => r.runId === run.id)).toBe(false);
    const workspace = (await host.workspaces()).find((value) => value.id === run.workspaceId)!;
    // Nothing changed, so the daemon delivered no branch and there is nothing to check out.
    expect(workspace.branch).toBeNull();
    expect(existsSync(workspace.path)).toBe(false);
    expect(git(bench.repo, "branch", "--list", "agent/*").trim()).toBe("");
    expect((await host.cleanWorkspaces(bench.repo)).removed).toEqual([]);
    expect((await host.workspaces()).map((value) => value.id)).toContain(workspace.id);
    await host.close();
  });
});
