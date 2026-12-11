import type { ContextResource, PreviewSourceBinding } from "@align/contracts";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { sampleGroupIdentity } from "../runtime/process-group.js";
import type { ProcessRegistry } from "../runtime/types.js";
import { RunStore } from "../work/run-store.js";
import { PreviewHost } from "./host.js";

const roots: string[] = [];
const hosts: PreviewHost[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.dispose()));
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const serverSource = `
import { createServer } from "node:http";
const value = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : fallback;
};
const host = value("--host", process.env.HOST);
const port = Number(value("--port", process.env.PORT));
const server = createServer((request, response) => {
  const url = new URL(request.url, "http://preview");
  if (url.pathname === "/crash") {
    response.end("stopping");
    return setTimeout(() => process.exit(7), 10);
  }
  if (url.pathname === "/redirect") {
    response.statusCode = 302;
    response.setHeader("Location", "/next?from=redirect");
    return response.end();
  }
  if (url.pathname === "/app.js") {
    response.setHeader("Content-Type", "text/javascript");
    return response.end("document.body.dataset.interactive = 'yes'");
  }
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end('<!doctype html><button id="count">Count</button><script src="/app.js"></script><p>' + url.searchParams.get("value") + '</p>');
});
server.listen(port, host, () => console.log("READY " + host + ":" + port));
`;

const binding: PreviewSourceBinding = {
  mode: "project",
  service: "loopback",
  repoRoot: "",
  workspaceId: null,
  runId: null,
  workId: null,
  openedAt: "2026-09-14T00:00:00.000Z",
  version: {
    kind: "working-tree",
    branch: "main",
    head: "head",
    tree: "tree",
    state: "state",
    dirtyPaths: [],
  },
};

const resource = (runner: "pnpm" | "npm", script = "dev"): ContextResource => ({
  id: `server-${runner}`,
  title: `${runner} server`,
  path: "package.json",
  kind: "component",
  ownerId: null,
  state: "reference",
  preview: {
    kind: "dev-server",
    cwd: ".",
    script,
    runner,
    readyPath: "/?value=ready",
    timeoutMs: 10_000,
    hostArg: "--host",
    portArg: "--port",
  },
});

async function project(scripts: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "align-dev-preview-"));
  roots.push(root);
  await writeFile(join(root, "package.json"), JSON.stringify({ private: true, scripts }));
  await writeFile(join(root, "server.mjs"), serverSource);
  await writeFile(
    join(root, "fail.mjs"),
    'process.stderr.write("registered server failed " + "x".repeat(50000)); process.exit(3)',
  );
  return root;
}

async function waitFor(check: () => Promise<boolean>, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((done) => setTimeout(done, 20));
  }
  throw new Error("timed out");
}

it("runs registered pnpm and npm scripts through the isolated proxy and reclaims every lease", async () => {
  for (const runner of ["pnpm", "npm"] as const) {
    const root = await project({ dev: "node server.mjs" });
    const active = new Set<number>();
    const processes: ProcessRegistry = {
      registerProcess: (pid) => void active.add(pid),
      releaseProcess: (pid) => void active.delete(pid),
    };
    const host = new PreviewHost({ processes });
    hosts.push(host);
    const reservation = host.reserve(null, root);
    let current = true;
    const session = await host.openReserved(
      reservation,
      resource(runner),
      { ...binding, repoRoot: root, openedAt: reservation.openedAt },
      async () => (current ? { status: "ready" } : { status: "stale", reason: "source changed" }),
    );
    expect(session.runtime).toMatchObject({ kind: "dev-server", runner, script: "dev" });
    expect(session.permissions).toMatchObject({
      projectFiles: "dev-server-output",
      managementBridge: "blocked",
    });
    expect(active.size).toBe(1);
    const page = await fetch(`${session.url}?value=proxied`);
    const html = await page.text();
    expect(html).toContain("Count");
    expect(html).toContain("proxied");
    expect(html).toContain("align-preview");
    expect(html).toContain(`/preview/${session.id}/app.js`);
    expect(await (await fetch(new URL("app.js", session.url))).text()).toContain("interactive");
    expect(await (await fetch(new URL("/app.js", session.url))).text()).toContain("interactive");
    expect(
      (await fetch(new URL("redirect", session.url), { redirect: "manual" })).headers.get(
        "location",
      ),
    ).toBe(`/preview/${session.id}/next?from=redirect`);
    expect(await fetch(session.url, { method: "POST" }).then((response) => response.status)).toBe(
      405,
    );
    expect(
      await fetch(
        `${new URL(session.url).origin}/preview/${session.id}/%2f%2fattacker.invalid/`,
      ).then((response) => response.status),
    ).toBe(403);
    const ready = session.runtime?.kind === "dev-server" ? session.runtime.logs.join("\n") : "";
    const port = /READY 127\.0\.0\.1:(\d+)/.exec(ready)?.[1];
    expect(port).toBeTruthy();
    current = false;
    expect(await fetch(session.url).then((response) => response.status)).toBe(409);
    expect(await host.status(session.id)).toMatchObject({ status: "stale" });
    await host.close(session.id);
    expect(active.size).toBe(0);
    expect(host.leaseSnapshots()).toEqual([]);
    await expect(fetch(`http://127.0.0.1:${port}`)).rejects.toThrow();
  }
});

it("returns bounded failure logs, permits an explicit retry, and reports a later process crash", async () => {
  const root = await project({ dev: "node fail.mjs" });
  const host = new PreviewHost();
  hosts.push(host);
  const failed = resource("pnpm");
  const first = host.reserve(null, root);
  const error = await host
    .openReserved(
      first,
      failed,
      { ...binding, repoRoot: root, openedAt: first.openedAt },
      async () => ({ status: "ready" }),
    )
    .catch((reason: Error) => reason);
  expect(error).toBeInstanceOf(Error);
  if (!(error instanceof Error)) throw new Error("expected failure");
  expect(error.message).toContain("registered server failed");
  expect(Buffer.byteLength(error.message)).toBeLessThan(18 * 1024);
  expect(host.leaseSnapshots()).toEqual([]);

  await writeFile(
    join(root, "package.json"),
    JSON.stringify({ private: true, scripts: { dev: "node server.mjs" } }),
  );
  const retry = host.reserve(null, root);
  const session = await host.openReserved(
    retry,
    failed,
    { ...binding, repoRoot: root, openedAt: retry.openedAt },
    async () => ({ status: "ready" }),
  );
  await fetch(new URL("crash", session.url));
  await waitFor(async () => (await host.status(session.id)).status === "exited");
  expect(await host.status(session.id)).toMatchObject({ status: "exited" });
  await host.close(session.id);
  expect(host.leaseSnapshots()).toEqual([]);
  expect(await readFile(join(root, "package.json"), "utf8")).toContain("server.mjs");
});

it("fails closed when a registered runner cannot be spawned", async () => {
  const root = await project({ dev: "node server.mjs" });
  const host = new PreviewHost();
  hosts.push(host);
  const reservation = host.reserve(null, root);
  const path = process.env.PATH;
  process.env.PATH = join(root, "missing-bin");
  try {
    await expect(
      host.openReserved(
        reservation,
        resource("pnpm"),
        { ...binding, repoRoot: root, openedAt: reservation.openedAt },
        async () => ({ status: "ready" }),
      ),
    ).rejects.toThrow(/pnpm|ENOENT/);
  } finally {
    process.env.PATH = path;
  }
  expect(host.leaseSnapshots()).toEqual([]);
});

it("registers its process group so a restarted Host can sweep the orphan", async () => {
  const root = await project({ dev: "node server.mjs" });
  const state = await mkdtemp(join(tmpdir(), "align-dev-preview-state-"));
  roots.push(state);
  const firstStore = new RunStore(root, state, { language: "zh" });
  await firstStore.load();
  const host = new PreviewHost({ processes: firstStore });
  hosts.push(host);
  const reservation = host.reserve(null, root);
  const session = await host.openReserved(
    reservation,
    resource("pnpm"),
    { ...binding, repoRoot: root, openedAt: reservation.openedAt },
    async () => ({ status: "ready" }),
  );
  const pgid = firstStore.livePgids()[0];
  expect(pgid).toEqual(expect.any(Number));

  // Simulate a Host process disappearing without PreviewHost.dispose(); the next generation owns
  // the durable process row and sweeps it before opening any new project work.
  firstStore.close();
  const restarted = new RunStore(root, state, { language: "zh" });
  await restarted.load();
  const swept = await restarted.sweep(sampleGroupIdentity, 1000);
  expect(swept.killed).toContain(pgid);
  await waitFor(async () => (await host.status(session.id)).status === "exited");
  expect(await fetch(session.url).then((response) => response.status)).toBe(409);
  expect(restarted.livePgids()).toEqual([]);
  restarted.close();
});
