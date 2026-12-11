import type { Run, Task } from "@align/contracts";
import {
  assertTaskDependencies,
  hostText,
  staleExecutionMessage,
  taskExecutionBasis,
} from "@align/contracts";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EngineDeps } from "./deps.js";
import { runDirOf } from "./sessions.js";
import { readDispatchInput } from "./input.js";

export async function executableTask(deps: EngineDeps, id: string): Promise<Task> {
  const task = (await deps.tasks()).find((t) => t.id === id);
  if (!task) throw new Error(hostText(deps.project().language).errors.unknownTask(id));
  assertTaskDependencies(task, deps.project().language);
  return task;
}

export interface ExecutionInputComponents {
  readonly workRevision: string;
  readonly dependencyRevisions: readonly {
    id: string;
    revision: string;
    fulfilled: boolean;
  }[];
  readonly checksRevision: string;
  readonly materialRevisions: readonly { path: string; revision: string }[];
  readonly scopeRevisions: readonly { id: string; revision: string }[];
}

export interface ExecutionInputReadback {
  readonly status: "current" | "stale" | "unrecorded" | "unavailable";
  readonly recordedBasis: string | null;
  readonly currentBasis: string | null;
  readonly stale: boolean | null;
  readonly components: ExecutionInputComponents | null;
  readonly recordedComponents: ExecutionInputComponents | null;
  readonly reason?: string;
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

type ExecutionInputDeps = Pick<
  EngineDeps,
  "store" | "context" | "areas" | "project" | "readProject"
> & { readonly tasks: () => Promise<readonly Task[]> };

const receiptOf = async (deps: ExecutionInputDeps, task: Task) => {
  const input = await readDispatchInput(deps, task);
  const project = (await deps.readProject?.()) ?? deps.project();
  const scope = input.chain.map((a) => ({
    id: a.id,
    title: a.title,
    summary: a.summary,
    paths: a.paths,
  }));
  // Keep the v1 basis byte-for-byte compatible; components explain a changed
  // input without replacing the existing execution/review authority.
  const basis = createHash("sha256")
    .update(taskExecutionBasis(task, project))
    .update(
      JSON.stringify({
        context: input.context,
        skipped: input.skipped,
        chain: scope,
      }),
    )
    .digest("hex");
  const components: ExecutionInputComponents = {
    workRevision: digest({
      id: task.id,
      title: task.title,
      goal: task.goal ?? "",
      acceptance: task.acceptance,
      areaId: task.areaId,
      parentId: task.parentId,
      inputRevision: task.inputRevision ?? "",
    }),
    dependencyRevisions: [...(task.dependencies ?? [])]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(({ id, revision, fulfilled }) => ({ id, revision, fulfilled })),
    checksRevision: digest({
      checks: project.checks,
      baseBranch: project.baseBranch ?? "",
      mergeStrategy: project.mergeStrategy ?? "merge",
    }),
    materialRevisions: [
      ...input.context.map(({ path, content }) => ({ path, revision: digest(content) })),
      ...input.skipped.map((path) => ({ path, revision: "missing" })),
    ],
    scopeRevisions: scope.map((value) => ({ id: value.id, revision: digest(value) })),
  };
  return { version: 2, basis, components };
};
const pathOf = (deps: Pick<EngineDeps, "store">, runId: string) =>
  join(runDirOf(deps.store, runId), "execution-input.json");

/** A runtime receipt outside the repository, durable across Host restarts. */
export async function recordExecutionInput(deps: EngineDeps, run: Run, task: Task): Promise<void> {
  await mkdir(runDirOf(deps.store, run.id), { recursive: true });
  await writeFile(pathOf(deps, run.id), JSON.stringify(await receiptOf(deps, task)), {
    flag: "wx",
  });
}

export async function assertExecutionInput(deps: EngineDeps, run: Run): Promise<Task> {
  const task = await executableTask(deps, run.taskId);
  let basis: unknown;
  try {
    basis = JSON.parse(await readFile(pathOf(deps, run.id), "utf8")).basis;
  } catch {
    /* Older runs keep their history but have no current verification receipt. */
  }
  if (basis !== (await receiptOf(deps, task)).basis)
    throw new Error(staleExecutionMessage(deps.project().language));
  return task;
}

function validComponents(value: unknown): value is ExecutionInputComponents {
  if (!value || typeof value !== "object") return false;
  const c = value as ExecutionInputComponents;
  const revision = (entry: { revision: string }) =>
    Boolean(entry && typeof entry.revision === "string");
  return (
    typeof c.workRevision === "string" &&
    typeof c.checksRevision === "string" &&
    Array.isArray(c.dependencyRevisions) &&
    c.dependencyRevisions.every(
      (entry) =>
        revision(entry) && typeof entry.id === "string" && typeof entry.fulfilled === "boolean",
    ) &&
    Array.isArray(c.materialRevisions) &&
    c.materialRevisions.every((entry) => revision(entry) && typeof entry.path === "string") &&
    Array.isArray(c.scopeRevisions) &&
    c.scopeRevisions.every((entry) => revision(entry) && typeof entry.id === "string")
  );
}

/** Read-only explanation of the same receipt that guards dispatch and merge. */
export async function readExecutionInputReceipt(
  deps: ExecutionInputDeps,
  runId: string,
): Promise<ExecutionInputReadback> {
  const empty = {
    recordedBasis: null,
    currentBasis: null,
    stale: null,
    components: null,
    recordedComponents: null,
  };
  const run = deps.store.runs.get(runId);
  if (!run) return { ...empty, status: "unavailable", reason: "missing_run" };
  if (!run.taskId) return { ...empty, status: "unrecorded", reason: "not_a_task" };
  let recorded: { version: number; basis: string; components?: ExecutionInputComponents } | null =
    null;
  let reason: string | undefined;
  try {
    const value = JSON.parse(await readFile(pathOf(deps, runId), "utf8"));
    if (
      !value ||
      ![1, 2].includes(value.version) ||
      typeof value.basis !== "string" ||
      !/^[a-f0-9]{64}$/.test(value.basis) ||
      (value.version === 2 && !validComponents(value.components))
    )
      throw new Error("invalid_receipt");
    recorded = value;
  } catch (error) {
    reason =
      (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing_receipt" : "unreadable_receipt";
  }
  try {
    const task = (await deps.tasks()).find((value) => value.id === run.taskId);
    if (!task)
      return {
        ...empty,
        recordedBasis: recorded?.basis ?? null,
        status: "unavailable",
        reason: "missing_work",
      };
    const current = await receiptOf(deps, task);
    return {
      recordedBasis: recorded?.basis ?? null,
      currentBasis: current.basis,
      stale: recorded ? recorded.basis !== current.basis : null,
      components: current.components,
      recordedComponents: recorded?.components ?? null,
      status: recorded
        ? recorded.basis === current.basis
          ? "current"
          : "stale"
        : reason === "missing_receipt"
          ? "unrecorded"
          : "unavailable",
      ...(reason ? { reason } : {}),
    };
  } catch {
    return {
      ...empty,
      recordedBasis: recorded?.basis ?? null,
      status: "unavailable",
      reason: "unreadable_inputs",
    };
  }
}
