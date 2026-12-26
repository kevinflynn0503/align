import type { Agent, ProjectPatch } from "@align/contracts";
import { providerForRuntime } from "@align/contracts";

import { scopedKey } from "../../host/queries.js";
import { providerId, toRuntimes } from "../../host/vm.js";
import { currentLang, msg } from "../../lib/i18n.js";
import { flushOnboardingDrafts } from "../onboarding.js";
import type { ActionCtx, Actions } from "../types.js";
import { modeAfterOpen } from "./window-mode.js";

type AgentActions = Pick<
  Actions,
  | "saveAgent"
  | "createChannelAgents"
  | "setAppsVisible"
  | "updateAgent"
  | "updateProject"
  | "pickAndOpenProject"
  | "openProject"
  | "probeRuntimes"
  | "setRuntimeBinary"
  | "setRuntimeEnv"
>;

const sameConfig = (
  left: import("@align/contracts").Agent,
  right: import("@align/contracts").Agent,
) =>
  (
    [
      "name",
      "description",
      "avatar",
      "envRefs",
      "runtime",
      "role",
      "model",
      "instructions",
      "isolation",
      "effort",
      "serviceTier",
      "maxConcurrent",
      "archived",
      "mcp",
      "disabledRuntimeSkills",
      "skills",
    ] as const
  ).every((key) => JSON.stringify(left[key]) === JSON.stringify(right[key]));

/** Agents, the project settings that pick between them, and the runtimes behind them. */
export function agentActions(ctx: ActionCtx): AgentActions {
  const { host, data, helpers, run, toast, client, switchProject } = ctx;
  return {
    saveAgent: async (input, options) => {
      const existing = input.id ? helpers.agentById(input.id) : undefined;
      const id = input.id ?? `agent-${crypto.randomUUID()}`;
      // `runtime` decides; `provider` is written to match it so older readers
      // (and the Host's own provider-based paths) still agree with the file.
      const runtime = input.runtime ?? existing?.runtime;
      const mcp = input.mcp ?? existing?.mcp;
      const skills = input.skills ?? existing?.skills ?? [];
      const description = input.description ?? existing?.description;
      const avatar = input.avatar !== undefined ? input.avatar : existing?.avatar;
      const envRefs = input.envRefs ?? existing?.envRefs;
      const serviceTier =
        input.serviceTier !== undefined ? input.serviceTier : existing?.serviceTier;
      const maxConcurrent =
        input.maxConcurrent !== undefined ? input.maxConcurrent : existing?.maxConcurrent;
      let savedId: string | null = null;
      await run(async () => {
        const current = await host.project();
        if (!current || current.repoRoot !== (options?.expectedRepoRoot ?? data.project?.repoRoot))
          throw new Error(msg("项目已切换，请重新打开 Agent 设置。"));
        const saved = await host.saveAgent(
          {
            id,
            name: input.name,
            ...(description !== undefined ? { description } : {}),
            ...(avatar !== undefined ? { avatar } : {}),
            ...(envRefs !== undefined ? { envRefs } : {}),
            provider: runtime
              ? providerForRuntime(runtime)
              : providerId(input.provider ?? existing?.provider ?? "codex"),
            ...(runtime ? { runtime } : {}),
            role: options?.coordinator ? "coordinator" : (input.role ?? existing?.role ?? "worker"),
            ...(mcp ? { mcp } : {}),
            disabledRuntimeSkills:
              input.disabledRuntimeSkills ?? existing?.disabledRuntimeSkills ?? [],
            ...(skills.length ? { skills } : {}),
            model: input.model,
            instructions: input.instructions ?? existing?.instructions ?? "",
            isolation: input.isolation ?? existing?.isolation ?? "worktree",
            effort: input.effort ?? existing?.effort ?? "",
            ...(serviceTier !== undefined ? { serviceTier } : {}),
            ...(maxConcurrent !== undefined ? { maxConcurrent } : {}),
            archived: input.archived ?? existing?.archived ?? false,
          },
          current.repoRoot,
        );
        // Binding is part of the receipt: a failed project write must keep the setup open.
        const bind = !saved.archived && (options?.coordinator || !current.coordinatorId);
        if (bind) await host.updateProject({ coordinatorId: saved.id });
        const [agents, project] = await Promise.all([host.agents(), host.project()]);
        if (project?.repoRoot !== current.repoRoot)
          throw new Error(msg("项目已切换，请重新打开 Agent 设置。"));
        const readback = agents.find((agent) => agent.id === saved.id);
        if (
          !readback ||
          !sameConfig(saved, readback) ||
          (bind && project.coordinatorId !== saved.id)
        )
          throw new Error(msg("未能读回 Agent 配置，请重试。"));
        client.setQueryData(scopedKey("agents", project.repoRoot), agents);
        client.setQueryData(["project"], project);
        savedId = saved.id;
      });
      return savedId;
    },
    createChannelAgents: async (members) => {
      const saved: Agent[] = [];
      await run(async () => {
        const root = data.project?.repoRoot;
        if (!root || (await host.project())?.repoRoot !== root)
          throw new Error(msg("项目或工作已切换"));
        const existing = await host.agents();
        const areas = await host.areas();
        for (const member of members) {
          const id = member.id ?? `agent-${crypto.randomUUID()}`;
          const agent = await host.saveAgent(
            {
              id,
              name: member.name,
              role: member.role,
              provider: providerForRuntime(member.runtime),
              runtime: member.runtime,
              model: member.model,
              effort: member.effort,
              instructions: existing.find((entry) => entry.id === id)?.instructions ?? "",
              isolation: "worktree",
              disabledRuntimeSkills: [],
              archived: false,
            },
            root,
          );
          saved.push(agent);
          for (const channelId of member.channelIds) {
            const area = areas.find((entry) => entry.id === channelId);
            if (!area) throw new Error(msg("未能读回 Agent 配置，请重试。"));
            const { result: _result, dependencies: _dependencies, ...fields } = area;
            await host.saveArea(
              { ...fields, owner: { kind: "agent", id: agent.id }, replaceOwner: true },
              root,
            );
          }
        }
        const [agents, readAreas, project] = await Promise.all([
          host.agents(),
          host.areas(),
          host.project(),
        ]);
        if (project?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
        for (const member of members.map((entry, index) => ({ ...entry, agent: saved[index]! })))
          if (
            !agents.some(
              (entry) => entry.id === member.agent.id && sameConfig(member.agent, entry),
            ) ||
            member.channelIds.some(
              (channelId) =>
                readAreas.find((entry) => entry.id === channelId)?.owner?.id !== member.agent.id,
            )
          )
            throw new Error(msg("未能读回 Agent 配置，请重试。"));
        client.setQueryData(scopedKey("agents", root), agents);
        await client.invalidateQueries();
      });
      return saved.length === members.length ? saved : [];
    },
    setAppsVisible: async (ids) => {
      const root = data.project?.repoRoot;
      if (!root || !host.projectConfiguration || !host.saveProjectNavigation) return false;
      let confirmed = false;
      await run(async () => {
        const current = await host.projectConfiguration!(root);
        const apps = new Set<string>(["notes", "memories", "ui-kit"]);
        const next = current.navigation.items.map((item) => ({
          id: item.id,
          visible: apps.has(item.id) ? ids.includes(item.id as (typeof ids)[number]) : item.visible,
        }));
        const receipt = await host.saveProjectNavigation!(
          { expectedRevision: current.navigation.revision, items: next },
          root,
        );
        const readback = await host.projectConfiguration!(root);
        if (
          readback.navigation.revision !== receipt.navigation.revision ||
          next.some(
            (item) =>
              readback.navigation.items.find((entry) => entry.id === item.id)?.visible !==
              item.visible,
          )
        )
          throw new Error(msg("项目导航保存结果未能确认，请重试。"));
        client.setQueryData(["project", "configuration", root], readback);
        confirmed = true;
      });
      return confirmed;
    },
    updateAgent: async (id, patch) => {
      let confirmed = false;
      let failure: unknown;
      await run(async () => {
        try {
          const root = data.project?.repoRoot;
          if (!root || (await host.project())?.repoRoot !== root)
            throw new Error(msg("项目或工作已切换"));
          const saved = await host.updateAgent(id, patch, root);
          const agents = await host.agents();
          if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
          const readback = agents.find((agent) => agent.id === id);
          if (!readback || !sameConfig(saved, readback))
            throw new Error(msg("未能读回 Agent 配置，请重试。"));
          client.setQueryData(scopedKey("agents", root), agents);
          await client.invalidateQueries({ queryKey: ["agent-activity"] });
          confirmed = true;
        } catch (error) {
          failure = error;
          throw error;
        }
      });
      if (!confirmed) throw failure ?? new Error(msg("未能读回 Agent 配置，请重试。"));
    },
    updateProject: (p) => {
      const hp: {
        -readonly [K in keyof ProjectPatch]: ProjectPatch[K];
      } = {};
      if (p.language !== undefined) hp.language = p.language;
      if (p.name !== undefined) hp.name = p.name;
      if (p.checks !== undefined) hp.checks = p.checks;
      if (p.defaultProvider !== undefined)
        hp.defaultProvider = p.defaultProvider as "codex" | "claude-code" | "opencode";
      if (p.coordinatorId !== undefined) hp.coordinatorId = p.coordinatorId;
      if (p.turnIdleTimeoutMin !== undefined) hp.turnIdleTimeoutMin = p.turnIdleTimeoutMin;
      if (p.runMaxHours !== undefined) hp.runMaxHours = p.runMaxHours;
      if (p.maxParallelRuns !== undefined) hp.maxParallelRuns = p.maxParallelRuns;
      if (p.baseBranch !== undefined) hp.baseBranch = p.baseBranch;
      if (p.mergeStrategy !== undefined) hp.mergeStrategy = p.mergeStrategy;
      if (p.setup !== undefined) hp.setup = p.setup;
      if (p.planning !== undefined) hp.planning = p.planning;
      let saved = false;
      return run(async () => {
        await host.updateProject(hp);
        saved = true;
      }).then(() => saved);
    },
    pickAndOpenProject: () => {
      if (!host.pickDirectory) return toast(msg("浏览器里没有目录选择器；在桌面端打开"));
      void run(async () => {
        const dir = await host.pickDirectory!();
        if (dir) {
          await flushOnboardingDrafts(host, data.project?.repoRoot ?? null);
          const entered = modeAfterOpen(ctx);
          entered(
            await switchProject(() => host.openProject(dir, { language: currentLang() })),
            dir,
          );
        }
      });
    },
    openProject: (root, options) =>
      void run(async () => {
        await flushOnboardingDrafts(host, data.project?.repoRoot ?? null);
        const entered = modeAfterOpen(ctx);
        entered(
          await switchProject(() =>
            host.openProject(root, { ...options, language: currentLang() }),
          ),
          root,
        );
      }),
    probeRuntimes: async (ids, options) => {
      let result: Awaited<ReturnType<Actions["probeRuntimes"]>> = null;
      await run(
        async () => {
          const receipt = await host.probeRuntimes(ids);
          const snapshot = await host.runtimes();
          client.setQueryData(["runtimes"], snapshot);
          const checked = new Set(receipt.map((runtime) => runtime.id));
          result = toRuntimes(snapshot.filter((runtime) => checked.has(runtime.id)));
        },
        options?.silent ? undefined : msg("已重新探测"),
      );
      return result;
    },
    setRuntimeBinary: (id, path) =>
      void run(async () => {
        await host.setRuntimeBinary(id, path);
        // Setting a binary changes what the next probe and dispatch will use;
        // read the Host's persisted snapshot back so the editor cannot keep
        // showing a stale override when the bridge batches its notification.
        client.setQueryData(["runtimes"], await host.runtimes());
      }),
    setRuntimeEnv: (id, env) => {
      if (!host.setRuntimeEnv) return toast(msg("这个 Host 不支持设置环境变量"));
      void run(async () => {
        await host.setRuntimeEnv!(id, env);
        client.setQueryData(["runtimes"], await host.runtimes());
      });
    },
  };
}
