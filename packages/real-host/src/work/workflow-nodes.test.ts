import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  workPhase,
  workStateClosed,
  workStateFor,
  workStatus,
  workTypesFromDefinition,
  type WorkDefinitionDeclaration,
  type WorkTypeDefinition,
} from "@align/contracts";
import { afterEach, expect, it } from "vitest";
import { parse, stringify } from "yaml";

import { WorkflowFiles } from "./workflow.js";

/*
 * What a node's `state` means, read off the project's declaration. Both
 * directions are the contracts authority's (`work-states`): this suite proves
 * the Host's own parse of a real `definition.yaml` and that authority agree,
 * that a project declaring its own words is understood without this repository
 * knowing them, and that the state a status is written back as is one the
 * declaration actually contains.
 */

const templates = fileURLToPath(new URL("../../../../resources/templates/", import.meta.url));

async function declared(templateId: string): Promise<WorkTypeDefinition[]> {
  const yaml = await readFile(join(templates, templateId, "definition.yaml"), "utf8");
  return workTypesFromDefinition(parse(yaml) as WorkDefinitionDeclaration);
}

const typeOf = (types: readonly WorkTypeDefinition[], id: string) =>
  types.find((type) => type.id === id)!;

const roots: string[] = [];
async function root() {
  const path = await mkdtemp(join(tmpdir(), "align-work-states-"));
  roots.push(path);
  return path;
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

it("reads the states a project declares itself, by their declared order", async () => {
  const types = await declared("research");
  const research = typeOf(types, "research");
  expect(research.states).toEqual(["question", "investigating", "concluded"]);
  // none of these three words appears in the product's own vocabulary
  expect(research.states.map((state) => workStatus(research, state))).toEqual([
    "todo",
    "running",
    "done",
  ]);
  const experiment = typeOf(types, "experiment");
  expect(experiment.states.map((state) => workStatus(experiment, state))).toEqual([
    "todo",
    "running",
    "done",
  ]);
  // and the label is the declared one, not a word this code keeps
  expect(research.stateLabels).toEqual({
    question: "待研究",
    investigating: "研究中",
    concluded: "已形成结论",
  });
});

it("hands the Host's own parse of that declaration the same types", async () => {
  const files = await WorkflowFiles.init(await root(), { templateId: "research" });
  expect((await files.readProject()).workTypes).toEqual(await declared("research"));
});

it("reads a maintained scope as maintained and a run in flight as running", async () => {
  const types = await declared("research");
  const project = typeOf(types, "project");
  expect(project.states).toContain("active");
  expect(workPhase(project, "active")).toBe("maintained");
  expect(workStatus(project, "active")).toBe("todo");
  // only a type whose role is the work itself means "running" by that word
  const working = { id: "w", role: "work", states: ["active", "done"], stateLabels: {} };
  expect(workStatus(working, "active")).toBe("running");
});

it("reads every state of the default task type, canceled included, as one closed question", async () => {
  const task = typeOf(await declared("work-default"), "task");
  expect(task.states.map((state) => [state, workStatus(task, state)])).toEqual([
    ["draft", "todo"],
    ["ready", "todo"],
    ["in_progress", "running"],
    ["blocked", "waiting"],
    ["review", "review"],
    ["done", "done"],
    ["canceled", "done"],
  ]);
  expect(workPhase(task, "canceled")).toBe("canceled");
  expect(task.states.filter((state) => workStateClosed(task, state))).toEqual(["done", "canceled"]);
});

it("writes a status back as a state the type declares, in its own words", async () => {
  const types = await declared("work-default");
  const task = typeOf(types, "task");
  expect(workStateFor(task, "draft", "running")).toBe("in_progress");
  expect(workStateFor(task, "in_progress", "waiting")).toBe("blocked");
  expect(workStateFor(task, "in_progress", "review")).toBe("review");
  expect(workStateFor(task, "review", "done")).toBe("done");
  expect(workStateFor(task, "in_progress", "todo")).toBe("ready");
  // a state that already means the wanted status is kept
  expect(workStateFor(task, "draft", "todo")).toBe("draft");
  expect(workStateFor(task, "canceled", "done")).toBe("canceled");
  // a project's own vocabulary, resolved from the declaration alone
  const research = typeOf(await declared("research"), "research");
  expect(workStateFor(research, "question", "running")).toBe("investigating");
  expect(workStateFor(research, "investigating", "done")).toBe("concluded");
  const narrow = { ...task, states: ["draft", "done"] };
  expect(() => workStateFor(narrow, "draft", "running")).toThrow(/no state/);
});

it("takes the status the UI's setStatus sends, where the status word itself is refused", async () => {
  const files = await WorkflowFiles.init(await root(), { templateId: "work-default" });
  const areas = await files.readAreas();
  const created = await files.createTask({ title: "改密码流程超时", areaId: areas[0]!.id });
  // the five-word status is not a state the project's declaration contains, so
  // it cannot be written as one — which is why the patch carries `status`
  await expect(files.updateTask(created.id, { workState: "running" })).rejects.toThrow(
    "Invalid work state",
  );
  const translated = await files.updateTask(created.id, { status: "running" });
  expect(translated.workState).toBe("in_progress");
  expect(translated.status).toBe("running");
});

/**
 * A project that declares its own words for the work a person executes: the
 * research template's `question / investigating / concluded` on its task type.
 * Nothing in this repository knows those three words, so a caller that
 * translated a status for itself could only get them wrong.
 */
async function ownWordsForTasks(): Promise<WorkflowFiles> {
  const path = await root();
  await WorkflowFiles.init(path, { templateId: "research" });
  const file = join(path, ".work", "definition.yaml");
  const definition = parse(await readFile(file, "utf8")) as WorkDefinitionDeclaration;
  const research = definition.types!["research"]!;
  await writeFile(
    file,
    stringify({
      ...definition,
      types: {
        ...definition.types,
        task: {
          ...definition.types!["task"]!,
          states: research.states,
          state_labels: research.state_labels,
        },
      },
    }),
  );
  return new WorkflowFiles(path);
}

it("translates a status into the project's own word, and refuses one it declares no state for", async () => {
  const files = await ownWordsForTasks();
  const areas = await files.readAreas();
  const created = await files.createTask({ title: "验证码服务为什么会超时", areaId: areas[0]!.id });
  expect(created.workState).toBe("question");

  const running = await files.updateTask(created.id, { status: "running" });
  expect(running.workState).toBe("investigating");
  expect(running.status).toBe("running");
  // and it is the stored state, not only the answer
  const readBack = (await files.readTasks()).find((task) => task.id === created.id);
  expect(readBack).toMatchObject({ workState: "investigating", status: "running" });

  // these three words mean todo / running / done and nothing else: a status
  // with no state to land in is refused by name instead of landing nearby
  await expect(files.updateTask(created.id, { status: "waiting" })).rejects.toThrow(
    /no state for task status waiting/,
  );
  expect((await files.readTasks()).find((task) => task.id === created.id)?.workState).toBe(
    "investigating",
  );
});

it("prefers a state the caller names over a status it also sends", async () => {
  const files = await ownWordsForTasks();
  const areas = await files.readAreas();
  const created = await files.createTask({ title: "抽样 200 条失败请求", areaId: areas[0]!.id });
  const updated = await files.updateTask(created.id, {
    workState: "concluded",
    status: "running",
  });
  expect(updated.workState).toBe("concluded");
  expect(updated.status).toBe("done");
});

it("names the project by its declared title, not by a root node that disagrees with it", async () => {
  const path = await root();
  await WorkflowFiles.init(path, {});
  const nodesFile = join(path, ".work", "nodes.yaml");
  const nodes = parse(await readFile(nodesFile, "utf8")) as { nodes: { title: string }[] };
  nodes.nodes[0]!.title = "Align";
  await writeFile(nodesFile, stringify(nodes));
  const configFile = join(path, ".work", "project.yaml");
  const config = parse(await readFile(configFile, "utf8")) as Record<string, unknown>;
  await writeFile(configFile, stringify({ ...config, title: "mermaid" }));
  expect((await new WorkflowFiles(path).readProject()).name).toBe("mermaid");
});
