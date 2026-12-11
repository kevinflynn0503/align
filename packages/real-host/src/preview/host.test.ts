import type { ContextResource, PreviewSourceBinding } from "@align/contracts";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { PreviewHost } from "./host.js";
import { normalizePreviewWorkspacePath } from "./leases.js";
import type { PreviewValidation } from "./source.js";

const hosts: PreviewHost[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.dispose()));
});

const source = (path = "demo/index.html", kind = "html"): ContextResource => ({
  id: "page",
  title: "Live page",
  path,
  kind,
  ownerId: null,
  state: "reference",
});
const status = async (url: URL | string, init?: RequestInit) => (await fetch(url, init)).status;
const open = (
  host: PreviewHost,
  root: string,
  resource: ContextResource,
  validate: () => Promise<PreviewValidation> = async () => ({ status: "ready" }),
) => {
  const reservation = host.reserve(null, root);
  const binding: PreviewSourceBinding = {
    mode: "project",
    service: "loopback",
    repoRoot: root,
    workspaceId: null,
    runId: null,
    workId: null,
    openedAt: reservation.openedAt,
    version: {
      kind: "working-tree",
      branch: "main",
      head: "head",
      tree: "tree",
      state: "state",
      dirtyPaths: [],
    },
  };
  return host.openReserved(reservation, resource, binding, validate);
};

it("runs registered HTML and component entries without changing project data", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-preview-"));
  await mkdir(join(root, ".work"));
  await mkdir(join(root, "demo"));
  const projectFact = "state: ready\n";
  await writeFile(join(root, ".work", "nodes.yaml"), projectFact);
  await writeFile(
    join(root, "demo", "index.html"),
    '<!doctype html><html><head><script src="app.js"></script></head><body><a href="next.html">Next</a><button>Use component</button></body></html>',
  );
  await writeFile(join(root, "demo", "app.js"), "document.body.dataset.running = 'yes';");
  await writeFile(join(root, "demo", "next.html"), "<!doctype html><p>Second page</p>");
  const host = new PreviewHost();
  hosts.push(host);

  const session = await open(host, root, source("demo/index.html", "component"));
  expect(session.source).toMatchObject({ path: "demo/index.html", kind: "component" });
  expect(session.permissions).toEqual({
    scripts: true,
    projectFiles: "entry-directory",
    network: "external-subresources-blocked",
    navigation: "local-or-exit",
    managementBridge: "blocked",
  });
  const page = await fetch(session.url);
  expect(page.status).toBe(200);
  expect(page.headers.get("content-security-policy")).toContain("connect-src 'self'");
  expect(page.headers.get("content-security-policy")).toContain("worker-src 'none'");
  expect(await page.text()).toContain("Use component");
  expect(await (await fetch(new URL("app.js", session.url))).text()).toContain("dataset.running");
  expect(await (await fetch(new URL("next.html", session.url))).text()).toContain("Second page");
  expect(await readFile(join(root, ".work", "nodes.yaml"), "utf8")).toBe(projectFact);
});

it("reports unavailable sources, confines resources, and revokes exited sessions", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-preview-"));
  const outside = await mkdtemp(join(tmpdir(), "align-preview-secret-"));
  await mkdir(join(root, "demo"));
  await mkdir(join(root, ".git"));
  await writeFile(join(root, "demo", "index.html"), '<link rel="stylesheet" href="missing.css">');
  await writeFile(join(root, "index.html"), "<!doctype html><p>Root page</p>");
  await writeFile(join(root, "readme.md"), "not runnable");
  await writeFile(join(root, ".git", "config"), "secret");
  await writeFile(join(root, ".env"), "TOKEN=secret");
  await writeFile(join(root, "secrets.txt"), "secret");
  await writeFile(join(outside, "secret.js"), "globalThis.secret = true");
  await symlink(join(outside, "secret.js"), join(root, "demo", "secret.js"));
  await symlink(join(root, ".env"), join(root, "public.js"));
  await symlink(join(root, ".git", "config"), join(root, "public.css"));
  await symlink(join(root, "secrets.txt"), join(root, "public.mjs"));
  const host = new PreviewHost();
  hosts.push(host);

  await expect(open(host, root, source("readme.md"))).rejects.toThrow(/no runnable HTML/);
  expect(host.leaseSnapshots()).toEqual([]);
  const session = await open(host, root, source());
  expect(await status(new URL("missing.css", session.url))).toBe(404);
  expect(await status(new URL("secret.js", session.url))).toBe(404);
  expect(
    await status(new URL("app.js", session.url), { headers: { "Sec-Fetch-Dest": "empty" } }),
  ).toBe(403);
  const rootSession = await open(host, root, source("index.html"));
  expect(await status(new URL(".git/config", rootSession.url))).toBe(403);
  expect(await status(new URL(".env", rootSession.url))).toBe(403);
  expect(await status(new URL("secrets.txt", rootSession.url))).toBe(415);
  expect(
    await status(`${new URL(rootSession.url).origin}/preview/${rootSession.id}/%2e%2e%2F.env`),
  ).toBe(403);
  for (const path of ["public.js", "public.css", "public.mjs"]) {
    const response = await fetch(new URL(path, rootSession.url));
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("secret");
  }
  expect(await host.close(session.id)).toEqual({ id: session.id, status: "closed" });
  expect((await fetch(session.url)).status).toBe(410);
  expect(await host.close(session.id)).toEqual({ id: session.id, status: "already_closed" });
});

it("keeps a stale binding until explicit close and reads a lost close receipt back", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-preview-status-"));
  await mkdir(join(root, "demo"));
  await writeFile(join(root, "demo", "index.html"), "<!doctype html><p>version one</p>");
  const host = new PreviewHost();
  hosts.push(host);
  let stale = false;
  const session = await open(host, root, source(), async () =>
    stale ? { status: "stale", reason: "candidate changed" } : { status: "ready" },
  );
  expect(host.leaseSnapshots()).toMatchObject([
    {
      state: "active",
      status: "ready",
      sessionId: session.id,
      source: { binding: { openedAt: session.source.binding.openedAt } },
    },
  ]);
  stale = true;
  expect(await host.status(session.id)).toMatchObject({
    status: "stale",
    reason: "candidate changed",
  });
  expect(host.leaseSnapshots()).toMatchObject([{ status: "stale" }]);
  stale = false;
  expect(await host.status(session.id)).toMatchObject({ status: "stale" });
  expect(await status(session.url)).toBe(409);
  expect(host.leasedWorkspacePaths()).toEqual([normalizePreviewWorkspacePath(root)]);
  expect(await host.close(session.id)).toEqual({ id: session.id, status: "closed" });
  expect(await host.status(session.id)).toMatchObject({ status: "exited", source: session.source });
  expect(await host.status("never-opened")).toMatchObject({ status: "unknown" });
  expect(host.leasedWorkspacePaths()).toEqual([]);
});

it("holds the lease until an in-flight validation settles during close", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-preview-closing-"));
  await mkdir(join(root, "demo"));
  await writeFile(join(root, "demo", "index.html"), "<!doctype html><p>closing</p>");
  const host = new PreviewHost();
  hosts.push(host);
  let finish!: (value: PreviewValidation) => void;
  let started!: () => void;
  let initial = true;
  const validationStarted = new Promise<void>((resolve) => (started = resolve));
  const gate = new Promise<PreviewValidation>((resolve) => (finish = resolve));
  const session = await open(host, root, source(), async () => {
    if (initial) {
      initial = false;
      return { status: "ready" };
    }
    started();
    return gate;
  });
  const checking = host.status(session.id);
  await validationStarted;
  let closed = false;
  const closing = host.close(session.id).then((receipt) => {
    closed = true;
    return receipt;
  });
  await host.withCleanupGuard(async (isLeased) => expect(isLeased(root)).toBe(true));
  expect(host.leaseSnapshots()).toMatchObject([{ status: "failed", sessionId: session.id }]);
  expect(closed).toBe(false);
  expect(await status(session.url)).toBe(410);
  finish({ status: "ready" });
  expect(await checking).toMatchObject({ status: "exited" });
  expect(await closing).toEqual({ id: session.id, status: "closed" });
  expect(host.leasedWorkspacePaths()).toEqual([]);
  await host.withCleanupGuard(async (isLeased) => {
    expect(isLeased(root)).toBe(false);
    expect(() => host.reserve("later", root)).toThrow(/正在清理/);
  });
  expect(host.leaseSnapshots()).toEqual([]);
});

it("waits for a pending component build to cancel and clean up during disposal", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-preview-dispose-build-"));
  const output = await mkdtemp(join(tmpdir(), "align-component-preview-pending-"));
  await mkdir(join(root, "demo"));
  await writeFile(join(root, "demo", "Component.tsx"), "export default () => null");
  await writeFile(join(output, "pending"), "building");
  let began!: () => void;
  let sawAbort!: () => void;
  let allowCleanup!: () => void;
  const started = new Promise<void>((resolve) => (began = resolve));
  const aborted = new Promise<void>((resolve) => (sawAbort = resolve));
  const cleanup = new Promise<void>((resolve) => (allowCleanup = resolve));
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    stdio: "ignore",
  });
  const host = new PreviewHost({
    buildComponent: async (_workspace, _resource, signal) => {
      began();
      if (!signal) throw new Error("missing preview cancellation signal");
      if (!signal.aborted)
        await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
      sawAbort();
      await cleanup;
      child.kill("SIGTERM");
      await once(child, "exit");
      await rm(output, { recursive: true, force: true });
      throw signal.reason;
    },
  });
  hosts.push(host);
  const resource = {
    ...source("demo/Component.tsx", "component"),
    preview: { kind: "component" as const },
  };
  const opening = open(host, root, resource);
  await started;
  expect(host.leaseSnapshots()).toMatchObject([{ state: "pending", status: "pending" }]);
  let disposed = false;
  const disposing = host.dispose().then(() => (disposed = true));
  await aborted;
  try {
    expect(disposed).toBe(false);
    expect(child.exitCode).toBeNull();
    expect((await stat(join(output, "pending"))).isFile()).toBe(true);
    expect(host.leaseSnapshots()).toMatchObject([{ state: "pending" }]);
  } finally {
    allowCleanup();
  }
  await expect(opening).rejects.toThrow(/退出/);
  await disposing;
  expect(disposed).toBe(true);
  expect(child.signalCode).toBe("SIGTERM");
  expect(await stat(output).catch(() => null)).toBeNull();
  expect(host.leaseSnapshots()).toEqual([]);
  await rm(root, { recursive: true, force: true });
});
