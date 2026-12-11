import { afterEach, beforeEach, expect, it } from "vitest";

import { readDaemonTasks } from "../../daemon/fake-daemon.fixture.js";
import type { DaemonTask } from "../../daemon/protocol.js";
import { type Bench, makeBench, openHost, taskStatus, waitFor } from "./host.fixture.js";

/*
 * Multica's daemon resumes a provider session only from the directory it ran
 * in (`prior_work_dir`); for worktree work that is the daemon's own worktree,
 * not anything Align can derive. The Host keeps it with the session, so a
 * follow-up after a Host restart continues the same CLI session.
 */

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

it("resumes the provider session from where the daemon ran it after a Host restart", async () => {
  const host = await openHost(bench);
  await host.updateProject({ checks: [] });
  const task = await host.createTask({ title: "写文件", areaId: "core" });
  const first = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  const [delivered] = readDaemonTasks(bench.daemonLog) as unknown as DaemonTask[];
  expect(delivered!.prior_session_id).toBeUndefined();
  await host.close();

  const reopened = await openHost(bench);
  await reopened.reject(first.id, "再改一下");
  await waitFor(async () => readDaemonTasks(bench.daemonLog).length === 2);
  const followUp = readDaemonTasks(bench.daemonLog)[1] as unknown as DaemonTask;
  expect(followUp.chat_session_id).toBe(delivered!.chat_session_id);
  // The fake codex names its thread `thread-1`; the fake daemon runs each
  // turn in `<workspaces-root>/<task id>/workdir`.
  expect(followUp.prior_session_id).toBe("thread-1");
  expect(followUp.prior_work_dir).toMatch(new RegExp(`${delivered!.id}/workdir$`));
  await waitFor(async () => (await taskStatus(reopened, task.id)) === "review");
  await reopened.close();
});
