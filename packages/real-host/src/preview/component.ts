import type { ContextResource } from "@align/contracts";
import { builtinModules } from "node:module";
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

import type { Plugin } from "esbuild";

const BUILTINS = new Set(
  builtinModules.flatMap((name) => [name, name.startsWith("node:") ? name : `node:${name}`]),
);
const COMPONENT_EXTENSIONS = new Set([".ts", ".tsx"]);
const MAX_MANIFEST_BYTES = 256 * 1024;
let compilerTail: Promise<void> = Promise.resolve();
type Esbuild = typeof import("esbuild");
let compilerModule: Promise<Esbuild> | null = null;

const inside = (root: string, path: string) => path === root || path.startsWith(`${root}${sep}`);
const slash = (path: string) => path.split(sep).join("/");
const packageName = (specifier: string) =>
  specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0]!;
const isBare = (specifier: string) =>
  !specifier.startsWith(".") && !specifier.startsWith("/") && !isAbsolute(specifier);

function dependencyPackage(root: string, path: string): string | null {
  const segments = relative(root, path).split(sep);
  const modules = segments.lastIndexOf("node_modules");
  const first = segments[modules + 1];
  if (modules < 0 || !first) return null;
  return first.startsWith("@") && segments[modules + 2]
    ? `${first}/${segments[modules + 2]}`
    : first;
}

function safeRelative(root: string, path: string, dependency = false): string {
  if (!inside(root, path)) throw new Error("组件引用离开了当前项目范围。");
  const value = relative(root, path);
  const segments = value.split(sep);
  const inModules = segments.includes("node_modules");
  if (
    segments.some(
      (segment) => segment.startsWith(".") && !(dependency && inModules && segment === ".pnpm"),
    )
  )
    throw new Error("组件不能读取隐藏的项目文件。");
  return slash(value);
}

async function checkedRealpath(root: string, path: string, dependency = false): Promise<string> {
  const target = await realpath(path).catch(() => path);
  safeRelative(root, target, dependency);
  if (!(await stat(target).catch(() => null))?.isFile())
    throw new Error("组件引用不是可读取文件。");
  return target;
}

function compiler(): Promise<Esbuild> {
  if (compilerModule) return compilerModule;
  compilerModule = (async () => {
    const resources = process.env.ALIGN_RESOURCE_DIR?.trim();
    if (!resources) return import("esbuild");
    const root = await realpath(resources);
    const entry = await realpath(join(root, "node_modules", "esbuild", "lib", "main.js"));
    if (!inside(root, entry)) throw new Error("打包组件编译器离开了 Host Resources。");
    return import(pathToFileURL(entry).href) as Promise<Esbuild>;
  })();
  return compilerModule;
}

interface Manifest {
  readonly path: string;
  readonly dependencies: ReadonlySet<string>;
}

async function manifestFrom(start: string, root: string): Promise<Manifest> {
  let directory = start;
  while (inside(root, directory)) {
    const path = join(directory, "package.json");
    const info = await stat(path).catch(() => null);
    if (info?.isFile()) {
      if (info.size > MAX_MANIFEST_BYTES) throw new Error("组件 package.json 过大，无法安全读取。");
      const checked = await checkedRealpath(root, path);
      let value: Record<string, unknown>;
      try {
        value = JSON.parse(await readFile(checked, "utf8")) as Record<string, unknown>;
      } catch {
        throw new Error(`组件 package.json 无法解析：${safeRelative(root, checked)}`);
      }
      const names = new Set<string>();
      for (const key of ["dependencies", "peerDependencies", "optionalDependencies"]) {
        const entries = value[key];
        if (entries && typeof entries === "object" && !Array.isArray(entries))
          Object.keys(entries).forEach((name) => names.add(name));
      }
      return { path: checked, dependencies: names };
    }
    if (directory === root) break;
    directory = dirname(directory);
  }
  throw new Error("组件入口必须属于含 package.json 的项目包。");
}

function dependencyError(specifier: string, manifest: Manifest, root: string): Error {
  return new Error(
    `组件依赖 ${JSON.stringify(packageName(specifier))} 未在 ${safeRelative(root, manifest.path)} 的 dependencies 或 peerDependencies 中声明。`,
  );
}

function exportImport(resource: ContextResource, entry: string): string {
  const name = resource.preview?.kind === "component" ? resource.preview.exportName : undefined;
  if (name && !/^[A-Za-z_$][\w$]*$/.test(name)) throw new Error("组件导出名不是合法标识符。");
  return name
    ? `import { ${name} as PreviewComponent } from ${JSON.stringify(entry)};`
    : `import PreviewComponent from ${JSON.stringify(entry)};`;
}

export interface ComponentArtifact {
  readonly root: string;
  readonly entry: string;
  readonly builtAt: string;
  dispose(): Promise<void>;
}

/** One controlled React bundle. It never loads project build config, plugins, scripts, or env. */
async function buildComponentPreviewOnce(
  workspaceRoot: string,
  resource: ContextResource,
  esbuild: Esbuild,
  signal?: AbortSignal,
): Promise<ComponentArtifact> {
  signal?.throwIfAborted();
  if (resource.preview?.kind !== "component") throw new Error("组件入口没有登记编译预览。");
  if (isAbsolute(resource.path) || resource.path.split(/[\\/]/).includes(".."))
    throw new Error("组件入口必须是项目内相对路径。");
  const root = await realpath(workspaceRoot);
  const entry = await checkedRealpath(root, resolve(root, resource.path));
  const extension = entry.slice(entry.lastIndexOf(".")).toLowerCase();
  if (!COMPONENT_EXTENSIONS.has(extension))
    throw new Error("组件编译入口必须是 .ts 或 .tsx 文件。");
  const entryManifest = await manifestFrom(dirname(entry), root);
  for (const name of ["react", "react-dom"])
    if (!entryManifest.dependencies.has(name)) throw dependencyError(name, entryManifest, root);
  signal?.throwIfAborted();

  const output = await realpath(await mkdtemp(join(tmpdir(), "align-component-preview-")));
  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    await rm(output, { recursive: true, force: true });
    disposed = true;
  };
  const manifests = new Map<string, Promise<Manifest>>();
  const manifestFor = (importer: string) => {
    const directory = importer ? dirname(importer) : dirname(entry);
    let pending = manifests.get(directory);
    if (!pending) {
      pending = manifestFrom(directory, root);
      manifests.set(directory, pending);
    }
    return pending;
  };
  const skip = {};
  const guard: Plugin = {
    name: "align-project-boundary",
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.pluginData === skip) return;
        if (BUILTINS.has(args.path) || BUILTINS.has(args.path.replace(/^node:/, "")))
          return { errors: [{ text: `Node 内置模块不允许进入组件预览：${args.path}` }] };
        if (/^[A-Za-z][A-Za-z\d+.-]*:/.test(args.path))
          return { errors: [{ text: `组件预览不允许 URL 模块：${args.path}` }] };
        if (args.path.startsWith("#"))
          return { errors: [{ text: `组件预览不允许 package imports 别名：${args.path}` }] };
        const importer = args.importer
          ? await realpath(args.importer).catch(() => args.importer)
          : "";
        const sourceImporter =
          !importer || !relative(root, importer).split(sep).includes("node_modules");
        if (isBare(args.path) && sourceImporter) {
          const manifest = await manifestFor(importer);
          if (!manifest.dependencies.has(packageName(args.path)))
            return { errors: [{ text: dependencyError(args.path, manifest, root).message }] };
        }
        const result = await build.resolve(args.path, {
          kind: args.kind,
          importer: args.importer,
          namespace: args.namespace,
          resolveDir: args.resolveDir,
          pluginData: skip,
          with: args.with,
        });
        if (result.errors.length) return { errors: result.errors, warnings: result.warnings };
        if (!result.path || result.external)
          return { errors: [{ text: `组件模块不能留到浏览器运行时解析：${args.path}` }] };
        try {
          const dependency = relative(root, result.path).split(sep).includes("node_modules");
          const checked = await checkedRealpath(root, result.path, dependency);
          const resolvedPackage = dependencyPackage(root, checked);
          if (sourceImporter && resolvedPackage) {
            const manifest = await manifestFor(importer);
            if (!manifest.dependencies.has(resolvedPackage))
              return {
                errors: [{ text: dependencyError(resolvedPackage, manifest, root).message }],
              };
          }
          return { path: checked, namespace: result.namespace, suffix: result.suffix };
        } catch (error) {
          return { errors: [{ text: error instanceof Error ? error.message : String(error) }] };
        }
      });
    },
  };

  let buildContext: Awaited<ReturnType<Esbuild["context"]>> | null = null;
  const cancel = () => void buildContext?.cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    signal?.throwIfAborted();
    buildContext = await esbuild.context({
      absWorkingDir: root,
      stdin: {
        sourcefile: "align-preview-entry.ts",
        resolveDir: dirname(entry),
        loader: "ts",
        contents: [
          'import { createElement } from "react";',
          'import { createRoot } from "react-dom/client";',
          exportImport(resource, entry),
          'const root = document.getElementById("align-preview-root");',
          'if (!root) throw new Error("Align preview mount is unavailable");',
          "createRoot(root).render(createElement(PreviewComponent));",
        ].join("\n"),
      },
      outdir: output,
      entryNames: "app",
      assetNames: "assets/[name]-[hash]",
      bundle: true,
      platform: "browser",
      format: "esm",
      target: "es2022",
      jsx: "automatic",
      conditions: ["browser", "import", "default"],
      mainFields: ["browser", "module", "main"],
      plugins: [guard],
      loader: {
        ".png": "file",
        ".jpg": "file",
        ".jpeg": "file",
        ".gif": "file",
        ".svg": "file",
        ".webp": "file",
        ".woff": "file",
        ".woff2": "file",
      },
      tsconfigRaw: {
        compilerOptions: {
          jsx: "react-jsx",
          target: "ES2022",
          useDefineForClassFields: true,
        },
      },
      define: { "process.env.NODE_ENV": '"development"' },
      legalComments: "eof",
      logLevel: "silent",
      logOverride: {
        "unsupported-dynamic-import": "error",
        "unsupported-require-call": "error",
      },
    });
    signal?.throwIfAborted();
    const result = await buildContext.rebuild();
    signal?.throwIfAborted();
    if (result.errors.length)
      throw new Error((await esbuild.formatMessages(result.errors, { kind: "error" })).join("\n"));
    const css = await stat(join(output, "app.css")).then(
      (value) => value.isFile(),
      () => false,
    );
    await writeFile(
      join(output, "index.html"),
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${css ? '<link rel="stylesheet" href="app.css">' : ""}</head><body><div id="align-preview-root"></div><script type="module" src="app.js"></script></body></html>`,
    );
    return {
      root: output,
      entry: join(output, "index.html"),
      builtAt: new Date().toISOString(),
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    await buildContext?.dispose();
  }
}

/** esbuild owns one process-wide service, so builds serialize before that service is stopped. */
export async function buildComponentPreview(
  workspaceRoot: string,
  resource: ContextResource,
  signal?: AbortSignal,
): Promise<ComponentArtifact> {
  const previous = compilerTail;
  let release!: () => void;
  compilerTail = new Promise<void>((resolve) => (release = resolve));
  await previous;
  let esbuild: Esbuild | null = null;
  try {
    signal?.throwIfAborted();
    esbuild = await compiler();
    signal?.throwIfAborted();
    return await buildComponentPreviewOnce(workspaceRoot, resource, esbuild, signal);
  } finally {
    try {
      esbuild?.stop();
    } finally {
      release();
    }
  }
}
