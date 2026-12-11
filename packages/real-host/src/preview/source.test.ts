import type { ContextResource, PreviewOpenInput, Review, Run, Workspace } from "@align/contracts";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { workspaceState } from "../workspace/git.js";
import { PreviewHost } from "./host.js";
import {
  previewReservationTarget,
  resolvePreviewSource,
  type PreviewSourceDeps,
} from "./source.js";

const git = (root: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

it("binds project and review previews to their actual working versions", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-preview-source-"));
  await mkdir(join(root, ".work", "examples"), { recursive: true });
  const page = join(root, ".work", "examples", "page.html");
  await writeFile(page, "<!doctype html><p>candidate</p>");
  git(root, "init", "-q", "-b", "main");
  git(root, "-c", "user.name=t", "-c", "user.email=t@t", "add", ".");
  git(root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "page");
  const commit = git(root, "rev-parse", "HEAD");
  const tree = git(root, "rev-parse", "HEAD^{tree}");
  const resource: ContextResource = {
    id: "page",
    title: "Page",
    path: ".work/examples/page.html",
    kind: "html",
    ownerId: null,
    state: "reference",
  };
  const workspace: Workspace & { readonly setupPhase: string } = {
    id: "workspace",
    kind: "shared",
    path: root,
    branch: "main",
    baseCommit: commit,
    dirty: false,
    taskId: "work",
    setupPhase: "ready",
  };
  const run = { id: "run", taskId: "work", workspaceId: workspace.id } as Run;
  const review: Review = {
    runId: run.id,
    taskId: "work",
    files: [],
    checks: [],
    decision: "pending",
    rejectReason: null,
    decidedAt: null,
    version: {
      candidateCommit: commit,
      candidateTree: tree,
      candidateState: await workspaceState(root),
      targetBranch: "main",
      targetCommit: commit,
      checkedAt: "2026-09-12T00:00:00.000Z",
    },
  };
  const resources = [resource],
    reviews = [review],
    runs = [run],
    workspaces = [workspace];
  const deps: PreviewSourceDeps = {
    repoRoot: root,
    resources: async () => resources,
    reviews: () => reviews,
    runs: () => runs,
    workspaces: () => workspaces,
    managedPaths: async () => [],
  };

  const projectInput: PreviewOpenInput = { resourceId: "page", source: { kind: "project" } };
  const project = await resolvePreviewSource(deps, projectInput);
  expect(project.binding).toMatchObject({ mode: "example", workspaceId: null });
  expect(await project.validate()).toEqual({ status: "ready" });

  const reviewInput: PreviewOpenInput = {
    resourceId: "page",
    source: { kind: "review", runId: "run", workId: "work" },
  };
  const target = previewReservationTarget(deps, reviewInput);
  expect(target).toEqual({
    workspaceId: "workspace",
    workspacePath: root,
  });
  const host = new PreviewHost();
  const reservation = host.reserve(target.workspaceId, target.workspacePath);
  const candidate = await resolvePreviewSource(deps, reviewInput, reservation.openedAt);
  expect(candidate.binding).toMatchObject({
    mode: "review",
    runId: "run",
    workId: "work",
    workspace: { setupPhase: "ready" },
  });
  expect(await candidate.validate()).toEqual({ status: "ready" });
  workspaces[0] = { ...workspace, branch: "other-branch" };
  expect(await candidate.validate()).toMatchObject({ status: "stale" });
  workspaces[0] = workspace;
  workspaces[0] = { ...workspace, setupPhase: "failed" };
  expect(await candidate.validate()).toMatchObject({ status: "stale" });
  workspaces[0] = workspace;
  reviews[0] = { ...review, decision: "merged" };
  expect(await candidate.validate()).toMatchObject({ status: "stale" });
  reviews[0] = review;
  const session = await host.openReserved(
    reservation,
    candidate.resource,
    candidate.binding,
    candidate.validate,
  );
  expect(await (await fetch(session.url)).text()).toContain("candidate");

  await writeFile(page, "<!doctype html><p>changed</p>");
  expect(await project.validate()).toMatchObject({ status: "stale" });
  expect(await host.status(session.id)).toMatchObject({ status: "stale", source: session.source });
  await host.close(session.id);
  await host.dispose();
});

it("recognizes only an explicitly registered dev-server manifest and makes edits stale", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-preview-dev-source-"));
  const manifest = join(root, "package.json");
  await writeFile(manifest, JSON.stringify({ scripts: { dev: "vite" } }));
  git(root, "init", "-q", "-b", "main");
  git(root, "-c", "user.name=t", "-c", "user.email=t@t", "add", ".");
  git(root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "manifest");
  const resource: ContextResource = {
    id: "dev",
    title: "Dev server",
    path: "package.json",
    kind: "component",
    ownerId: null,
    state: "reference",
    preview: {
      kind: "dev-server",
      cwd: ".",
      script: "dev",
      runner: "pnpm",
      readyPath: "/",
      hostArg: "--host",
      portArg: "--port",
    },
  };
  const deps: PreviewSourceDeps = {
    repoRoot: root,
    resources: async () => [resource],
    reviews: () => [],
    runs: () => [],
    workspaces: () => [],
    managedPaths: async () => [],
  };
  const resolved = await resolvePreviewSource(deps, {
    resourceId: resource.id,
    source: { kind: "project" },
  });
  expect(await resolved.validate()).toEqual({ status: "ready" });
  await writeFile(manifest, JSON.stringify({ scripts: { dev: "vite --strictPort" } }));
  expect(await resolved.validate()).toMatchObject({ status: "stale" });
  const { preview: _preview, ...unregistered } = resource;
  await expect(
    resolvePreviewSource(
      { ...deps, resources: async () => [unregistered] },
      { resourceId: resource.id, source: { kind: "project" } },
    ),
  ).rejects.toThrow(/没有可运行/);
});
