import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";

import type { RuntimeModelOption } from "@align/contracts";

import type { RuntimeEntry } from "../runtime/catalog.js";
import { mcpHeaders } from "../runtime/mcp.js";
import {
  RuntimeInputUnavailable,
  type AgentRuntime,
  type AgentSession,
  type EventSink,
  type McpServerSpec,
  type PromptInput,
  type RuntimeDriver,
  type RuntimeHealth,
  type SessionOptions,
  type TurnResult,
} from "../runtime/types.js";
import { contentTypeOf } from "./attachments.js";
import type { DaemonHub, RegisteredRuntime } from "./hub.js";
import { MessageProjector } from "./messages.js";
import type { DaemonMcpConfig, DaemonSkill } from "./protocol.js";

/*
 * An Align runtime backed by the agent runtime's daemon (Multica's, patched):
 * every turn is one daemon chat task, resumed through the provider session and
 * work directory the daemon reported last time (the caller persists both, so a
 * Host restart resumes). Images and files travel as the task's attachments,
 * which the agent fetches with `attachment download`; what it uploads lands in
 * the turn's output directory and on the timeline as a `file` event.
 */

export type DaemonBackend = Pick<RuntimeEntry, "key" | "kind" | "provider">;

/** The version a model id carries (`gpt-6.2-sol` → [6, 2]); none for ids like `codex-auto-review`. */
function versionOf(id: string): number[] | null {
  const match = id.match(/\d+(?:\.\d+)*/);
  return match ? match[0].split(".").map(Number) : null;
}

/** Newest model first, the way people pick one; unversioned ids last; otherwise the CLI's own order. */
export function newestFirst<T extends { id: string }>(models: readonly T[]): T[] {
  return models
    .map((model, index) => ({ model, index, version: versionOf(model.id) }))
    .sort((a, b) => {
      if (!a.version || !b.version) return a.version ? -1 : b.version ? 1 : a.index - b.index;
      for (let i = 0; i < Math.max(a.version.length, b.version.length); i++) {
        const diff = (b.version[i] ?? 0) - (a.version[i] ?? 0);
        if (diff) return diff;
      }
      return a.index - b.index;
    })
    .map(({ model }) => model);
}

function modelCatalog(runtime: RegisteredRuntime): RuntimeModelOption[] {
  return newestFirst(runtime.models).map((model) => ({
    id: model.id,
    ...(model.label ? { label: model.label } : {}),
    ...(model.default ? { default: true } : {}),
    ...(model.thinking?.supported_levels?.length
      ? { efforts: model.thinking.supported_levels.map((level) => level.value).filter(Boolean) }
      : {}),
    ...(model.thinking?.default_level ? { defaultEffort: model.thinking.default_level } : {}),
    ...(model.service_tiers?.length
      ? {
          serviceTiers: model.service_tiers.map((tier) => ({
            id: tier.id,
            name: tier.name ?? tier.id,
          })),
        }
      : {}),
  })) as RuntimeModelOption[];
}

/** Claude-style `mcpServers`; header references are resolved here, values never touch disk. */
function mcpConfig(
  servers: readonly McpServerSpec[],
  env: Readonly<Record<string, string | undefined>>,
): DaemonMcpConfig {
  const mcpServers: Record<string, Record<string, unknown>> = {};
  for (const server of servers) {
    mcpServers[server.name] =
      "command" in server
        ? { command: server.command, args: [...server.args], env: { ...server.env } }
        : { type: server.transport, url: server.url, headers: mcpHeaders(server, env) };
  }
  return { mcpServers };
}

function skills(options: SessionOptions): DaemonSkill[] {
  return (options.skills ?? []).map((skill) => ({
    id: skill.name,
    name: skill.name,
    description: skill.description,
    content: skill.content,
    files: skill.files.map((file) => ({ path: file.path, content: file.content })),
  }));
}

/** The Host's driver: every runtime, the CLIs' own inventory and restarts go through one daemon. */
export function daemonDriver(hub: DaemonHub): RuntimeDriver {
  return {
    runtime: (entry) => createDaemonRuntime(entry, hub),
    inventory: (provider) => hub.inventory(provider),
    restart: () => hub.restart(),
  };
}

export function createDaemonRuntime(backend: DaemonBackend, hub: DaemonHub): AgentRuntime {
  return {
    kind: backend.kind,
    key: backend.key,
    supportsImages: true,
    async probe(): Promise<RuntimeHealth> {
      const runtime = await hub.withModels(backend.provider);
      if (!runtime)
        return {
          kind: backend.kind,
          key: backend.key,
          status: "missing",
          message: "This CLI was not found on this computer.",
        };
      const catalog = modelCatalog(runtime);
      return {
        kind: backend.kind,
        key: backend.key,
        status: "ready",
        version: runtime.version,
        models: catalog.map((model) => model.id),
        modelCatalog: catalog,
        efforts: [...new Set(catalog.flatMap((model) => model.efforts ?? []))],
      };
    },
    async openSession(options: SessionOptions): Promise<AgentSession> {
      await hub.start();
      return new DaemonSession(backend, hub, options);
    },
  };
}

class DaemonSession implements AgentSession {
  readonly #backend: DaemonBackend;
  readonly #hub: DaemonHub;
  readonly #options: SessionOptions;
  readonly #chat: string;
  readonly #agent: string;
  readonly #project = randomUUID();
  #sessionId: string | null;
  #workDir: string | null;
  #task: string | null = null;

  constructor(backend: DaemonBackend, hub: DaemonHub, options: SessionOptions) {
    this.#backend = backend;
    this.#hub = hub;
    this.#options = options;
    // One daemon conversation per Align conversation: its turns continue one
    // provider session and, in worktree mode, one branch.
    this.#chat = options.identity?.conversationId ?? randomUUID();
    this.#agent = options.identity?.agentId ?? randomUUID();
    this.#sessionId = options.resume;
    this.#workDir = options.resume ? (options.resumeWorkDir ?? null) : null;
  }

  #remember(workDir: string | undefined): void {
    if (workDir) this.#workDir = workDir;
  }

  get id(): string | null {
    return this.#sessionId;
  }

  async prompt(input: PromptInput, sink: EventSink): Promise<TurnResult> {
    const runtime = (await this.#hub.runtimes()).find((r) => r.provider === this.#backend.provider);
    if (!runtime)
      return {
        stop: "error",
        sessionId: this.#sessionId,
        finalText: "",
        error: `${this.#backend.key} is not available on this computer`,
      };
    const text = input.text;
    const options = this.#options;
    const projector = new MessageProjector();
    /** Text steered into this turn that the agent never received. */
    const unsent: string[] = [];
    // In place the work dir is the directory itself.
    const workDir = this.#sessionId
      ? (this.#workDir ?? (options.isolation ? undefined : options.cwd))
      : undefined;
    const turnId = randomUUID();
    let attachments: { id: string; filename: string; content_type: string }[];
    try {
      attachments = await Promise.all([
        ...(input.images ?? []).map((image) => this.#hub.attach(this.#chat, { path: image.path })),
        ...(input.files ?? []).map((file) => this.#hub.attach(this.#chat, file)),
      ]);
    } catch (error) {
      return {
        stop: "error",
        sessionId: this.#sessionId,
        finalText: "",
        error: error instanceof Error ? error.message : String(error),
      };
    }
    const outputDir = input.outputDir ?? join(tmpdir(), "align-files", turnId);
    /** An uploaded file, stored under the turn's output directory, never overwriting one. */
    const store = async (file: { name: string; contentType: string; bytes: Buffer }) => {
      await mkdir(outputDir, { recursive: true });
      const ext = extname(file.name);
      const stem = file.name.slice(0, file.name.length - ext.length);
      for (let n = 1; ; n++) {
        const name = n === 1 ? file.name : `${stem}-${n}${ext}`;
        const path = join(outputDir, name);
        try {
          await writeFile(path, file.bytes, { flag: "wx" });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "EEXIST" && n < 1000) continue;
          throw error;
        }
        sink({
          kind: "file",
          at: new Date().toISOString(),
          role: "agent",
          name,
          path,
          contentType: file.contentType || contentTypeOf(name),
          size: file.bytes.length,
        });
        return { path };
      }
    };
    return new Promise<TurnResult>((resolve) => {
      const settle = (result: TurnResult) => {
        this.#task = null;
        if (unsent.length) result = { ...result, unsent };
        sink({
          kind: "turn",
          at: new Date().toISOString(),
          phase: "stopped",
          turnId,
          stopReason: result.stop,
        });
        resolve(result);
      };
      this.#task = this.#hub.enqueue(
        {
          id: turnId,
          agent_id: this.#agent,
          runtime_id: runtime.id,
          issue_id: "",
          chat_session_id: this.#chat,
          chat_message: text,
          ...(attachments.length ? { chat_message_attachments: attachments } : {}),
          ...(this.#sessionId ? { prior_session_id: this.#sessionId } : {}),
          ...(workDir ? { prior_work_dir: workDir } : {}),
          agent: {
            id: this.#agent,
            name: options.identity?.agentName || "Align",
            instructions: options.systemPrompt,
            model: options.model,
            thinking_level: options.effort,
            service_tier: options.serviceTier ?? "",
            custom_env: { ...options.env },
            custom_args: [],
            mcp_config: options.mcpServers.length
              ? mcpConfig(options.mcpServers, { ...process.env, ...options.env })
              : null,
            skills: skills(options),
            disabled_runtime_skills: (options.disabledRuntimeSkills ?? []).map((skill) => ({
              runtime_id: runtime.id,
              provider: this.#backend.provider,
              root: skill.root,
              key: skill.key,
              name: skill.name,
              ...(skill.plugin ? { plugin: skill.plugin } : {}),
            })),
          },
          project_id: this.#project,
          project_title: basename(options.cwd),
          project_resources: [
            {
              id: "workdir",
              resource_type: "local_directory",
              resource_ref: {
                local_path: options.cwd,
                daemon_id: "",
                execution_mode: options.isolation ?? "in_place",
                label: basename(options.cwd),
              },
            },
          ],
          repos: [],
        },
        {
          onStart: () =>
            sink({ kind: "turn", at: new Date().toISOString(), phase: "started", turnId }),
          onMessages: (messages) => {
            for (const message of messages)
              for (const event of projector.project(message)) sink(event);
          },
          onSession: (sessionId, workDir) => {
            this.#sessionId = sessionId;
            this.#remember(workDir);
          },
          onUsage: () => undefined,
          onComplete: (result) => {
            for (const event of projector.flush()) sink(event);
            if (result.sessionId) this.#sessionId = result.sessionId;
            this.#remember(result.workDir);
            settle({
              stop: "end_turn",
              sessionId: this.#sessionId,
              ...(this.#workDir ? { workDir: this.#workDir } : {}),
              finalText: result.output || projector.text,
              ...(result.branch ? { branch: result.branch } : {}),
            });
          },
          onFail: (result) => {
            for (const event of projector.flush()) sink(event);
            if (result.sessionId) this.#sessionId = result.sessionId;
            this.#remember(result.workDir);
            settle({
              stop: "error",
              sessionId: this.#sessionId,
              ...(this.#workDir ? { workDir: this.#workDir } : {}),
              finalText: projector.text,
              error: result.error,
            });
          },
          onCancelled: () => {
            for (const event of projector.flush()) sink(event);
            settle({
              stop: "cancelled",
              sessionId: this.#sessionId,
              ...(this.#workDir ? { workDir: this.#workDir } : {}),
              finalText: projector.text,
            });
          },
          onUndelivered: (undelivered) => unsent.push(undelivered),
          onFile: store,
        },
      );
    });
  }

  async steer(text: string): Promise<void> {
    // No running turn to take it: the caller queues it as the next turn's input.
    if (!this.#task || !this.#hub.supplement(this.#task, text))
      throw new RuntimeInputUnavailable("The turn has already ended.");
  }

  async cancel(): Promise<void> {
    if (this.#task) this.#hub.cancel(this.#task);
  }

  async close(): Promise<void> {
    await this.cancel();
  }
}
