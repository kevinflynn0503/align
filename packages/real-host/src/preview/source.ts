import type {
  ContextResource,
  PreviewOpenInput,
  PreviewSourceBinding,
  PreviewStatus,
  Review,
  Run,
  Workspace,
} from "@align/contracts";

import {
  changedPaths,
  currentBranch,
  head,
  revision,
  treeRevision,
  treeWithPathsFrom,
  workspaceState,
} from "../workspace/git.js";

export type PreviewValidation = Pick<PreviewStatus, "status" | "reason">;

export interface PreviewSourceDeps {
  readonly repoRoot: string;
  readonly resources: () => Promise<readonly ContextResource[]>;
  readonly reviews: () => readonly Review[];
  readonly runs: () => readonly Run[];
  readonly workspaces: () => readonly Workspace[];
  readonly managedPaths: () => Promise<readonly string[]>;
}

export interface PreviewReservationTarget {
  readonly workspaceId: string | null;
  readonly workspacePath: string;
}

export interface ResolvedPreviewSource extends PreviewReservationTarget {
  readonly resource: ContextResource;
  readonly binding: PreviewSourceBinding;
  readonly validate: () => Promise<PreviewValidation>;
}

type ReviewPreviewInput = PreviewOpenInput & {
  readonly source: Extract<PreviewOpenInput["source"], { kind: "review" }>;
};

const setupPhaseOf = (workspace: Workspace) =>
  (workspace as Workspace & { readonly setupPhase?: string }).setupPhase;

const registered = (resources: readonly ContextResource[], id: string) => {
  const resource = resources.find((item) => item.id === id);
  if (!resource) throw new Error("预览入口已不在当前项目登记中。");
  const extension = resource.path.toLowerCase().slice(resource.path.lastIndexOf("."));
  if (
    extension !== ".html" &&
    !(resource.preview?.kind === "component" && (extension === ".ts" || extension === ".tsx")) &&
    !(resource.preview?.kind === "dev-server" && extension === ".json")
  )
    throw new Error("这个登记来源没有可运行的 HTML、TS/TSX 组件或开发服务入口。");
  return resource;
};

const sameRegistration = (resource: ContextResource, current: ContextResource) =>
  resource.path === current.path &&
  resource.kind === current.kind &&
  resource.title === current.title &&
  JSON.stringify(resource.preview) === JSON.stringify(current.preview);

async function workingVersion(root: string, excluded: readonly string[]) {
  const [branch, commit, tree, state, dirtyPaths] = await Promise.all([
    currentBranch(root),
    head(root),
    treeRevision(root),
    workspaceState(root, excluded),
    changedPaths(root, excluded),
  ]);
  return { kind: "working-tree" as const, branch, head: commit, tree, state, dirtyPaths };
}

const sameWorkingVersion = (
  left: Awaited<ReturnType<typeof workingVersion>>,
  right: Awaited<ReturnType<typeof workingVersion>>,
) =>
  left.branch === right.branch &&
  left.head === right.head &&
  left.tree === right.tree &&
  left.state === right.state;

function reviewRecords(
  deps: PreviewSourceDeps,
  source: Extract<PreviewOpenInput["source"], { kind: "review" }>,
) {
  const review = deps.reviews().find((item) => item.runId === source.runId);
  const run = deps.runs().find((item) => item.id === source.runId);
  const workspace = run && deps.workspaces().find((item) => item.id === run.workspaceId);
  if (!review || !run || !workspace) throw new Error("这份审查的候选工作区已不可用。");
  if (review.taskId !== source.workId || run.taskId !== source.workId)
    throw new Error("预览请求与这份审查的工作不一致。");
  if (!review.version) throw new Error("这份审查没有受检候选版本，请先重新检查。");
  return { review, run, workspace, version: review.version };
}

export function previewReservationTarget(
  deps: PreviewSourceDeps,
  input: PreviewOpenInput,
): PreviewReservationTarget {
  if (input.source.kind === "project") return { workspaceId: null, workspacePath: deps.repoRoot };
  const { workspace } = reviewRecords(deps, input.source);
  return { workspaceId: workspace.id, workspacePath: workspace.path };
}

async function resolveProjectSource(
  deps: PreviewSourceDeps,
  input: PreviewOpenInput,
  resource: ContextResource,
  openedAt: string,
): Promise<ResolvedPreviewSource> {
  const version = await workingVersion(deps.repoRoot, []);
  const binding: PreviewSourceBinding = {
    mode: resource.path.startsWith(".work/examples/") ? "example" : "project",
    service: "loopback",
    repoRoot: deps.repoRoot,
    workspaceId: null,
    runId: null,
    workId: input.source.kind === "project" ? (input.source.workId ?? null) : null,
    openedAt,
    version,
  };
  return {
    workspaceId: null,
    workspacePath: deps.repoRoot,
    resource,
    binding,
    validate: async () => {
      const current = (await deps.resources()).find((item) => item.id === resource.id);
      if (!current) return { status: "invalid", reason: "预览入口已从项目登记中移除。" };
      if (!sameRegistration(resource, current))
        return { status: "stale", reason: "预览入口的登记来源已经变化。" };
      return sameWorkingVersion(version, await workingVersion(deps.repoRoot, []))
        ? { status: "ready" }
        : { status: "stale", reason: "项目内容已经变化，请重新打开预览。" };
    },
  };
}

async function reviewMatches(
  deps: PreviewSourceDeps,
  input: ReviewPreviewInput,
  expected: ReturnType<typeof reviewRecords>,
  managed: readonly string[],
): Promise<PreviewValidation> {
  let current: ReturnType<typeof reviewRecords>;
  try {
    current = reviewRecords(deps, input.source);
  } catch (error) {
    return { status: "invalid", reason: error instanceof Error ? error.message : String(error) };
  }
  const version = current.version;
  if (
    current.workspace.id !== expected.workspace.id ||
    current.workspace.path !== expected.workspace.path ||
    current.workspace.branch !== expected.workspace.branch ||
    current.workspace.dirty !== expected.workspace.dirty ||
    setupPhaseOf(current.workspace) !== setupPhaseOf(expected.workspace) ||
    current.review.decision !== expected.review.decision ||
    JSON.stringify(current.workspace.origin) !== JSON.stringify(expected.workspace.origin) ||
    JSON.stringify(version) !== JSON.stringify(expected.version)
  )
    return { status: "stale", reason: "审查或候选工作区已经变化。" };
  try {
    const [candidateCommit, candidateTree, candidateState, targetCommit, branchCommit] =
      await Promise.all([
        head(current.workspace.path),
        current.workspace.kind === "worktree"
          ? treeWithPathsFrom(
              current.workspace.path,
              version.candidateCommit,
              version.targetCommit,
              managed,
            )
          : treeRevision(current.workspace.path, version.candidateCommit),
        workspaceState(current.workspace.path, managed),
        revision(deps.repoRoot, `refs/heads/${version.targetBranch}`),
        current.workspace.branch
          ? revision(deps.repoRoot, `refs/heads/${current.workspace.branch}`)
          : Promise.resolve(version.candidateCommit),
      ]);
    return candidateCommit === version.candidateCommit &&
      candidateTree === version.candidateTree &&
      candidateState === version.candidateState &&
      targetCommit === version.targetCommit &&
      branchCommit === version.candidateCommit
      ? { status: "ready" }
      : { status: "stale", reason: "受检候选或目标版本已经变化。" };
  } catch (error) {
    return { status: "invalid", reason: error instanceof Error ? error.message : String(error) };
  }
}

async function resolveReviewSource(
  deps: PreviewSourceDeps,
  input: ReviewPreviewInput,
  resource: ContextResource,
  openedAt: string,
): Promise<ResolvedPreviewSource> {
  const records = reviewRecords(deps, input.source);
  const managed = await deps.managedPaths();
  const initial = await reviewMatches(deps, input, records, managed);
  if (initial.status !== "ready") throw new Error(initial.reason ?? "受检候选版本已不可用。");
  const dirtyPaths = await changedPaths(records.workspace.path, managed);
  const setupPhase = setupPhaseOf(records.workspace);
  const binding: PreviewSourceBinding = {
    mode: "review",
    service: "loopback",
    repoRoot: deps.repoRoot,
    workspaceId: records.workspace.id,
    runId: records.run.id,
    workId: records.review.taskId,
    openedAt,
    workspace: {
      branch: records.workspace.branch,
      dirty: records.workspace.dirty,
      ...(setupPhase ? { setupPhase } : {}),
      ...(records.workspace.origin ? { origin: records.workspace.origin } : {}),
    },
    version: { kind: "review", ...records.version, dirtyPaths },
  };
  return {
    workspaceId: records.workspace.id,
    workspacePath: records.workspace.path,
    resource,
    binding,
    validate: async () => {
      const current = (await deps.resources()).find((item) => item.id === resource.id);
      if (!current) return { status: "invalid", reason: "预览入口已从项目登记中移除。" };
      if (!sameRegistration(resource, current))
        return { status: "stale", reason: "预览入口的登记来源已经变化。" };
      return reviewMatches(deps, input, records, managed);
    },
  };
}

export async function resolvePreviewSource(
  deps: PreviewSourceDeps,
  input: PreviewOpenInput,
  openedAt = new Date().toISOString(),
): Promise<ResolvedPreviewSource> {
  const resource = registered(await deps.resources(), input.resourceId);
  return input.source.kind === "review"
    ? resolveReviewSource(deps, input as ReviewPreviewInput, resource, openedAt)
    : resolveProjectSource(deps, input, resource, openedAt);
}
