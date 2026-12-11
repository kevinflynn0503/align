import type { ContextResource, PreviewSourceBinding } from "@align/contracts";
import { cp, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";

import { buildComponentPreview } from "./component.js";
import { PreviewHost } from "./host.js";

const hosts: PreviewHost[] = [];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.dispose()));
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const outputs = async () =>
  (await readdir(tmpdir())).filter((name) => name.startsWith("align-component-preview-"));

it("builds an interactive TSX bundle and rejects unsafe or broken imports", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-component-project-"));
  const outside = await mkdtemp(join(tmpdir(), "align-component-outside-"));
  dirs.push(root, outside);
  await mkdir(join(root, "src"), { recursive: true });
  await mkdir(join(root, "node_modules"), { recursive: true });
  const installed = resolve(import.meta.dirname, "../../../ui/node_modules");
  const installedPeer = resolve(await realpath(join(installed, "react-dom")), "..", "scheduler");
  for (const name of ["react", "react-dom", "scheduler"])
    await cp(
      name === "scheduler" ? installedPeer : join(installed, name),
      join(root, "node_modules", name),
      {
        recursive: true,
        dereference: true,
      },
    );
  await writeFile(
    join(root, "src", "package.json"),
    JSON.stringify({ dependencies: { react: "19.2.8", "react-dom": "19.2.8" } }),
  );
  await writeFile(join(root, "src", "logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await writeFile(
    join(root, "src", "style.css"),
    '.counter{color:rgb(12,34,56);background-image:url("./logo.svg")}',
  );
  await writeFile(
    join(root, "src", "Counter.tsx"),
    'import {useState} from "react";import "./style.css";export default function Counter(){const [n,setN]=useState(0);return <button className="counter" onClick={()=>setN(n+1)}>Count {n}</button>}',
  );
  const resource: ContextResource = {
    id: "counter",
    title: "Counter",
    path: "src/Counter.tsx",
    kind: "component",
    ownerId: null,
    state: "reference",
    preview: { kind: "component" },
  };
  const host = new PreviewHost();
  hosts.push(host);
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
  const before = await outputs();
  const session = await host.openReserved(reservation, resource, binding, async () => ({
    status: "ready",
  }));
  expect(session.runtime).toMatchObject({ kind: "component-bundle", compiler: "esbuild" });
  expect(session.permissions.projectFiles).toBe("bundled-output");
  expect(await (await fetch(session.url)).text()).toContain('src="app.js"');
  const script = await (await fetch(new URL("app.js", session.url))).text();
  expect(script).toContain("Count");
  expect(script).toContain("@license React");
  const css = await (await fetch(new URL("app.css", session.url))).text();
  expect(css).toContain("rgb(12, 34, 56)");
  const asset = /url\(["']?(\.\/assets\/[^)"']+)/.exec(css)?.[1];
  expect(asset && (await fetch(new URL(asset, session.url))).status).toBe(200);
  expect((await outputs()).filter((name) => !before.includes(name))).toHaveLength(1);
  await host.close(session.id);
  expect((await fetch(session.url)).status).toBe(410);
  expect(await outputs()).toEqual(before);

  const active = buildComponentPreview(root, resource);
  const controller = new AbortController();
  const queued = buildComponentPreview(root, resource, controller.signal);
  controller.abort(new Error("queued Host exited"));
  const artifact = await active;
  await expect(queued).rejects.toThrow("queued Host exited");
  await artifact.dispose();
  expect(await outputs()).toEqual(before);

  await writeFile(join(root, "src", ".secret.ts"), "export default 1");
  await writeFile(join(outside, "escape.ts"), "export default 1");
  await symlink(join(outside, "escape.ts"), join(root, "src", "escape.ts"));
  for (const source of [
    'import value from "./.secret";export default ()=>value',
    'import value from "./escape";export default ()=>value',
    'import fs from "node:fs";export default ()=>fs',
    'import remote from "https://example.invalid/a.js";export default ()=>remote',
    'import value from "left-pad";export default ()=>value',
    'import value from "../node_modules/scheduler/index.js";export default ()=>value',
    `import value from ${JSON.stringify(join(root, "node_modules/scheduler/index.js"))};export default ()=>value`,
    "export default async()=>import(prompt())",
    "export default function Broken( {",
  ]) {
    await writeFile(join(root, "src", "Counter.tsx"), source);
    const attempt = host.reserve(null, root);
    await expect(
      host.openReserved(
        attempt,
        resource,
        { ...binding, openedAt: attempt.openedAt },
        async () => ({
          status: "ready",
        }),
      ),
    ).rejects.toThrow();
    expect(host.leaseSnapshots()).toEqual([]);
    expect(await outputs()).toEqual(before);
  }
});
