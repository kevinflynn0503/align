import { execFileSync } from "node:child_process";
import { chmod, cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initWorkflow } from "../work/workflow-init.js";
import { renderRuntime } from "../coordination/prompt/assemble.js";
import { cliLauncher, nodeCommand } from "../coordination/node-runtime.js";

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "align-package-runtime-"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

it("uses packaged resources and refuses an incomplete template before writing project files", async () => {
  const resources = join(directory, "resources");
  vi.stubEnv("ALIGN_RESOURCE_DIR", resources);
  const repo = join(directory, "repo");
  await mkdir(repo);
  await expect(initWorkflow(repo)).rejects.toThrow("definition.yaml");
  expect(existsSync(join(repo, ".work"))).toBe(false);
  await mkdir(join(resources, "templates", "work-default"), { recursive: true });
  await cp(
    join(import.meta.dirname, "../../../../resources/templates/work-default"),
    join(resources, "templates/work-default"),
    { recursive: true },
  );
  await initWorkflow(repo);
  const project = await readFile(join(repo, ".work/project.yaml"), "utf8");
  await initWorkflow(repo);
  expect(await readFile(join(repo, ".work/project.yaml"), "utf8")).toBe(project);
  const facts = {
    taskId: "selected-task",
    workspace: repo,
    commandFamilies: "task",
    nodeDecisionsPath: ".work/decisions/project.md",
  };
  expect(() => renderRuntime("en", facts, [])).toThrow("runtime.en.md");
  await writeFile(join(resources, "runtime.md"), "中文模板 {{taskId}}");
  await writeFile(join(resources, "runtime.en.md"), "English template {{taskId}}");
  expect(renderRuntime("zh", facts, [])).toBe("中文模板 selected-task");
  expect(renderRuntime("en", facts, [])).toBe("English template selected-task");
});

it("runs the generated CLI without PATH Node and preserves quoted paths and arguments", async () => {
  const entry = join(directory, "CLI's $(touch PWNED).mjs");
  const state = join(directory, "state with spaces");
  vi.stubEnv("ALIGN_NODE_EXECUTABLE", process.execPath);
  vi.stubEnv("ALIGN_HOST_VERSION", "0.1.0-test");
  await writeFile(
    entry,
    "process.stdout.write(JSON.stringify({args:process.argv.slice(2),nodeMode:process.env.ELECTRON_RUN_AS_NODE,state:process.env.ALIGN_STATE_DIR,version:process.env.ALIGN_HOST_VERSION}));",
  );
  const shim = join(directory, "align");
  await writeFile(shim, cliLauncher(entry, state));
  await chmod(shim, 0o700);
  const args = ["two words", "$(touch PWNED)", "single'quote"];
  const result = JSON.parse(
    execFileSync(shim, args, { cwd: directory, env: { PATH: "/no-node" }, encoding: "utf8" }),
  );
  expect(result).toEqual({ args, nodeMode: "1", state, version: "0.1.0-test" });
  expect(existsSync(join(directory, "PWNED"))).toBe(false);
  expect(nodeCommand().env.ELECTRON_RUN_AS_NODE).toBe("1");
});
