import { agentAssignee, commandUsage } from "@align/contracts";
import { commandFamilies, effectiveAreaAssignment, hostText } from "@align/contracts";

import { teamRoster } from "../../roster.js";
import {
  CommandError,
  defineCommand,
  list,
  optionalStr,
  recorded,
  required,
  str,
  type Command,
} from "../registry.js";

/**
 * The `area`, `agent`, `run`, `file` and `doctor` families of
 * docs/product/32 §7.2. Every run may read and change the tree.
 */

const areaList = defineCommand({
  name: "area.list",
  async handler(ctx) {
    const agents = await ctx.deps.host.agents();
    const areas = await ctx.deps.host.areas();
    return {
      areas: areas.map((a) => ({
        id: a.id,
        title: a.title,
        parentId: a.parentId,
        owner: effectiveAreaAssignment(areas, a.id, agents),
        paths: a.paths,
      })),
    };
  },
});

const areaGet = defineCommand({
  name: "area.get",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const id = required(text, areaGet.descriptor, args, "id");
    const areas = await ctx.deps.host.areas();
    const area = areas.find((a) => a.id === id);
    if (!area)
      throw new CommandError(
        "unknown_area",
        text.errors.unknownArea(id),
        text.hints.unknownCommand,
      );
    return {
      area,
      owner: effectiveAreaAssignment(areas, area.id, await ctx.deps.host.agents()),
    };
  },
});

const areaCreate = defineCommand({
  name: "area.create",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const title = required(text, areaCreate.descriptor, args, "title");
    const id =
      optionalStr(args.id) ??
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
    const parentId = optionalStr(args.parent) ?? null;
    const isolation = optionalStr(args.worktreeIsolation)?.toLowerCase();
    if (isolation !== undefined && isolation !== "true" && isolation !== "false")
      throw new CommandError(
        "bad_args",
        ctx.language === "en"
          ? "worktreeIsolation must be true or false."
          : "worktreeIsolation 只能是 true 或 false。",
        commandUsage(areaCreate.descriptor),
      );
    const input = {
      id,
      title,
      parentId,
      owner: agentAssignee(optionalStr(args.owner)),
      paths: list(args.paths),
      summary: optionalStr(args.summary) ?? "",
      docs: [],
      ...(isolation ? { policy: { worktreeIsolation: isolation === "true" } } : {}),
    };
    // Every node lives in `.work/nodes.yaml`, so the file the write touches is
    // known before it happens — which is what makes it undoable (32 §8.2).
    const area = await recorded(
      ctx,
      { kind: "area.create", paths: [".work/nodes.yaml"] },
      () => ctx.deps.host.saveArea(input),
      (created) => text.events.areaCreated(created.id, created.title),
    );
    return { area };
  },
});

const agentList = defineCommand({
  name: "agent.list",
  async handler(ctx) {
    const [agents, areas, runtimes, project] = await Promise.all([
      ctx.deps.host.agents(),
      ctx.deps.host.areas(),
      ctx.deps.host.runtimes?.() ?? Promise.resolve([]),
      ctx.deps.host.project(),
    ]);
    // The lead's prompt lists the same roster; archived Agents are listed too,
    // marked, so a person asking about one gets an answer instead of silence.
    const members = teamRoster({
      agents,
      areas,
      runs: ctx.deps.store.runs.values(),
      runtimes,
      leadId: project?.coordinatorId ?? null,
    });
    return {
      agents: [
        ...members.map((m) => ({
          id: m.id,
          name: m.name,
          provider: agents.find((a) => a.id === m.id)?.provider,
          archived: false,
          lead: m.lead,
          availability: m.availability,
          state: m.load,
          activeRuns: m.activeRuns,
          maxConcurrent: m.maxConcurrent,
          availableSlots: m.availableSlots,
          runId: m.runId,
          taskId: m.taskId,
          areas: areas
            .filter((area) => area.owner?.kind === "agent" && area.owner.id === m.id)
            .map((area) => area.id),
        })),
        ...agents
          .filter((a) => a.archived)
          .map((a) => ({ id: a.id, name: a.name, provider: a.provider, archived: true })),
      ],
    };
  },
});

const runStop = defineCommand({
  name: "run.stop",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const runId = required(text, runStop.descriptor, args, "runId");
    await ctx.deps.host.stopRun(runId);
    return { ok: true, runId };
  },
});

const fileRead = defineCommand({
  name: "file.read",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const path = required(text, fileRead.descriptor, args, "path");
    return { path, content: await ctx.deps.host.readFile(path) };
  },
});

const fileWrite = defineCommand({
  name: "file.write",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const path = required(text, fileWrite.descriptor, args, "path");
    // Path safety (escaping the repository) is the Host's.
    // `expected` is the caller's read of the file. Handing it over is what lets
    // the Host refuse rather than overwrite a concurrent edit.
    await ctx.deps.host.writeFile(path, str(args.content), optionalStr(args.expected));
    return { ok: true, path };
  },
});

const doctor = defineCommand({
  name: "doctor",
  async handler(ctx) {
    return {
      connected: true,
      url: ctx.deps.bridge.url(),
      runId: ctx.runId,
      taskId: ctx.taskId,
      agentId: ctx.agentId,
      language: ctx.language,
      project: ctx.project
        ? { name: ctx.project.name, repoRoot: ctx.project.repoRoot, checks: ctx.project.checks }
        : null,
      families: commandFamilies(),
    };
  },
});

export const workspaceCommands: readonly Command[] = [
  areaList,
  areaGet,
  areaCreate,
  agentList,
  runStop,
  fileRead,
  fileWrite,
  doctor,
];
