import type { Agent, CheckResult, Task, Workspace } from "@align/contracts";
import { areaChain, hostText } from "@align/contracts";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import {
  WORKTREES_DIR,
  assertSharedWorkspace,
  changedPaths,
  checkoutReview,
  currentBranch,
  head,
} from "../../workspace/git.js";
import { RotatingLog } from "../../runtime/rotating-log.js";
import type { EngineDeps } from "./deps.js";
import { runDirOf } from "./sessions.js";
import type { ProcessRegistry } from "../../runtime/types.js";

/**
 * The steps of a Run that talk to the outside world: its workspace record,
 * the project's setup commands in a review checkout that was just created,
 * and the checks at the end.
 */

/** Each setup command and each check gets this long. */
const COMMAND_TIMEOUT_MS = 10 * 60_000;

/** Where the task's work runs (channel policy, else the Agent's own setting): business logic. */
export async function isolationOf(
  deps: EngineDeps,
  task: Task,
  agent: Agent,
): Promise<Workspace["kind"]> {
  const chain = areaChain(await deps.areas(), task.areaId);
  const channelWorktree = [...chain]
    .reverse()
    .find((area) => area.policy?.worktreeIsolation !== undefined)?.policy?.worktreeIsolation;
  return channelWorktree === true
    ? "worktree"
    : channelWorktree === false
      ? "shared"
      : agent.isolation;
}

/**
 * The task's workspace record, reused across its Runs. A `worktree` one has
 * no checkout yet: Multica's daemon runs each turn in a worktree of its own
 * and delivers a branch, which Align then checks out at `path` for review
 * (`checkoutReview`). A `shared` one is the repository itself.
 */
export async function workspaceFor(deps: EngineDeps, task: Task, agent: Agent): Promise<Workspace> {
  const { store, project } = deps;
  const existing = [...store.workspaces.values()].find((w) => w.taskId === task.id);
  if (existing) {
    if (existing.kind === "shared") await assertSharedWorkspace(project().repoRoot, existing);
    return existing;
  }
  const root = project().repoRoot;
  const kind = await isolationOf(deps, task, agent);
  const managed = (await deps.managedPaths?.()) ?? [];
  const uncommittedPaths = await changedPaths(root, managed);
  const ref = (await currentBranch(root)) || "HEAD";
  const id = randomUUID();
  const ws: Workspace = {
    id,
    kind,
    path:
      kind === "worktree"
        ? join(root, WORKTREES_DIR, task.id.replace(/[^a-z0-9-]+/gi, "-").toLowerCase())
        : root,
    branch: null,
    baseCommit: await head(root),
    dirty: false,
    taskId: task.id,
    // The daemon's worktree starts from what the user sees, uncommitted work included.
    origin: { ref, uncommittedPaths, included: true },
  };
  store.workspaces.set(ws.id, ws);
  store.emit("workspaces", [ws.id]);
  return ws;
}

/** Remembers which branch holds the task's work. */
export function recordBranch(deps: EngineDeps, workspace: Workspace, branch: string): Workspace {
  const current = deps.store.workspaces.get(workspace.id) ?? workspace;
  if (current.branch === branch) return current;
  const recorded = { ...current, branch };
  deps.store.workspaces.set(workspace.id, recorded);
  deps.store.emit("workspaces", [workspace.id]);
  return recorded;
}

/**
 * Records the branch the daemon delivered and checks it out for review. A
 * new review checkout gets `project.setup` (again after an interrupted
 * preparation); later deliveries move it to the branch's new tip.
 */
export async function receiveBranch(
  deps: EngineDeps,
  runId: string,
  workspace: Workspace,
  branch: string,
  signal?: AbortSignal,
): Promise<Workspace> {
  const created = await checkoutReview(deps.project().repoRoot, workspace.path, branch);
  let received = recordBranch(deps, workspace, branch);
  if (created) {
    received = { ...received, setupPhase: "pending" };
    deps.store.workspaces.set(workspace.id, received);
    deps.store.emit("workspaces", [workspace.id]);
  }
  // Also finishes a preparation a Host restart interrupted.
  await setupWorkspace(deps, runId, received, signal);
  return deps.store.workspaces.get(workspace.id) ?? received;
}

/**
 * `project.setup` in a review checkout this Host just created (32 §10.1): a
 * fresh checkout has no `node_modules`, so without `pnpm install` the checks
 * cannot pass. Multica's daemon has no notion of repository setup commands
 * (its "environments" are long-running dev servers), and its worktree only
 * exists while the agent runs, so setup stays Align's: once per review
 * checkout, before its first checks; the agent is told the same commands for
 * its own worktree in the run prompt. Each command is announced on the Run,
 * its output goes to the Run's `stderr.log`. Interrupted preparation stays
 * pending across restarts; completed failures remain explicit.
 */
export async function setupWorkspace(
  deps: EngineDeps,
  runId: string,
  workspace: Workspace,
  signal?: AbortSignal,
): Promise<void> {
  const { store } = deps;
  const current = store.workspaces.get(workspace.id) ?? workspace;
  if (current.setupPhase !== "pending") return;
  const setPhase = (setupPhase: NonNullable<Workspace["setupPhase"]>) => {
    store.workspaces.set(workspace.id, {
      ...(store.workspaces.get(workspace.id) ?? current),
      setupPhase,
    });
    store.emit("workspaces", [workspace.id]);
  };
  setPhase("pending");
  const project = deps.project();
  const commands = (project.setup ?? []).map((c) => c.trim()).filter(Boolean);
  if (!commands.length) {
    setPhase("ready");
    return;
  }
  const text = hostText(project.language).events;
  const log = new RotatingLog(join(runDirOf(store, runId), "stderr.log"));
  const at = () => new Date().toISOString();
  let failed = false;
  for (const command of commands) {
    if (signal?.aborted) break;
    store.push(runId, { kind: "progress", at: at(), text: text.workspaceSetup(command) });
    log.write(`$ ${command}\n`);
    const result = await shell(command, workspace.path, COMMAND_TIMEOUT_MS, signal, {
      registry: store,
      runId,
    });
    if (result.output)
      log.write(result.output.endsWith("\n") ? result.output : `${result.output}\n`);
    if (result.exitCode !== 0) {
      failed = true;
      store.push(runId, {
        kind: "progress",
        at: at(),
        text: text.workspaceSetupFailed(command, result.exitCode, tail(result.output, 20)),
      });
    }
  }
  if (!signal?.aborted) setPhase(failed ? "failed" : "ready");
}

/** `sh -c command` in `cwd`; never throws, a failure to start counts as exit 1. */
async function shell(
  command: string,
  cwd: string,
  timeout: number,
  signal?: AbortSignal,
  execution?: { registry: ProcessRegistry; runId: string },
): Promise<{ exitCode: number; output: string }> {
  if (signal?.aborted) return { exitCode: 1, output: "" };
  const child = spawn("sh", ["-c", command], {
    cwd,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  const cancel = () => {
    const pid = child.pid;
    if (!pid) return;
    try {
      if (process.platform === "win32") child.kill("SIGKILL");
      else process.kill(-pid, "SIGKILL");
    } catch {
      // The command already exited.
    }
  };
  try {
    if (child.pid && execution) execution.registry.registerProcess(child.pid, execution.runId);
  } catch (error) {
    cancel();
    throw error;
  }
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, timeout);
  const chunks: Buffer[] = [];
  let bytes = 0;
  const collect = (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > 16 * 1024 * 1024) cancel();
    else chunks.push(chunk);
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  return new Promise((resolve) => {
    let failure = "";
    child.on("error", (error) => {
      failure = error.message;
    });
    child.on("close", (code) => {
      if (child.pid && execution) execution.registry.releaseProcess(child.pid);
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      resolve({ exitCode: code ?? 1, output: Buffer.concat(chunks).toString("utf8") || failure });
    });
  });
}

/** `project.checks`, each with its exit code and the tail of its output. */
export async function runChecks(
  commands: readonly string[],
  cwd: string,
  signal?: AbortSignal,
  execution?: { registry: ProcessRegistry; runId: string },
): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  for (const command of commands) {
    if (signal?.aborted) break;
    const result = await shell(command, cwd, COMMAND_TIMEOUT_MS, signal, execution);
    out.push({ command, exitCode: result.exitCode, tail: tail(result.output) });
  }
  return out;
}

function tail(text: string, lines = 40): string {
  const all = text.trimEnd().split("\n");
  return all.slice(-lines).join("\n");
}
