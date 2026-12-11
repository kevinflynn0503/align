import { resolveAgentEnvironment } from "../../runtime/agent-environment.js";
import { resolveAgentMcp } from "../mcp/configuration.js";
import type { Agent, Run } from "@align/contracts";
import { createHash } from "node:crypto";
import { delimiter, join } from "node:path";

import type { AgentBridge } from "../agent-bridge.js";
import type { RunStore } from "../../work/run-store.js";
import type { RuntimeRegistry } from "../../runtime/index.js";
import type {
  AgentSession,
  McpServerSpec,
  RuntimeKind,
  SessionOptions,
  SkillInput,
} from "../../runtime/types.js";
import { nodeCommand } from "../node-runtime.js";
import { sessionScopeOf } from "../../work/session-scope.js";
import { RUNTIME_MARKER_DIR, excludeFromStatus } from "../../workspace/git.js";

/**
 * Sessions belong to an Agent × conversation/squad/workspace scope × runtime (docs/product/32
 * §5.4): every Run of the same Agent in the same worktree continues one
 * provider session, and a chat Run (no workspace) continues the Agent's
 * session in the repository root. The provider handle and the directory the
 * daemon ran it in are persisted, so a Host restart resumes the same
 * conversation.
 *
 * A turn with new settings or bridge credentials reopens the CLI connection
 * with that runtime's persisted provider handle. A previous Run's expired MCP
 * token must never remain in a live CLI's environment.
 */

export interface TurnInput {
  readonly run: Run;
  readonly agent: Agent;
  readonly cwd: string;
  /** Layered system prompt (32 §6.2 ① ②); the daemon decides how to deliver it. */
  readonly systemPrompt: string;
  readonly model: string;
  readonly effort: string;
  readonly bridgeToken: string;
  /** The Agent's skills for this turn (32 §6.3), inline. */
  readonly skills: readonly SkillInput[];
  /** The work runs in its own worktree of `cwd` and comes back as a branch. */
  readonly isolation?: "worktree" | undefined;
}

export interface LiveSession {
  readonly kind: RuntimeKind;
  readonly runtimeId: string;
  readonly session: AgentSession;
  readonly resumed?: boolean;
}

interface Entry extends LiveSession {
  readonly signature: string;
}

export interface SessionDeps {
  readonly repoRoot?: () => string;
  readonly store: RunStore;
  readonly bridge: AgentBridge;
  readonly runtimes: RuntimeRegistry;
  /** Absolute path of the compiled `mcp-stdio.js` shim. */
  readonly shimPath: string;
  /** `<stateDir>/bin`, prepended to the child's PATH (32 §6.4). */
  readonly binDir: string;
}

export class SessionPool {
  readonly #entries = new Map<string, Entry>();
  #closed = false;

  constructor(private readonly deps: SessionDeps) {}

  /** The session for this turn: the Agent's live one, or a newly opened one. */
  async open(input: TurnInput): Promise<LiveSession> {
    if (this.#closed) throw new Error("Session pool is closed");
    const runtime = this.deps.runtimes.runtimeFor(input.agent);
    const runtimeId = `${runtime.kind}:${runtime.key}`;
    const runtimeEnv = await this.deps.runtimes.executionEnvironmentFor(input.agent);
    const agentEnv = resolveAgentEnvironment(input.agent.envRefs, runtimeEnv);
    const key = `${input.agent.id}\u0000${sessionScopeOf(input.run)}`;
    if (!this.deps.repoRoot) throw new Error("MCP project scope unavailable");
    const { servers: mcp } = await resolveAgentMcp(
      this.deps.repoRoot(),
      input.agent,
      this.deps.runtimes.driver,
      true,
      undefined,
      { ...runtimeEnv, ...agentEnv },
    );
    const signature = JSON.stringify([
      mcp,
      runtimeId,
      input.model,
      input.effort,
      input.agent.serviceTier ?? "",
      input.agent.disabledRuntimeSkills,
      input.agent.envRefs,
      createHash("sha256")
        .update(JSON.stringify([runtimeEnv, agentEnv]))
        .digest("hex"),
      input.cwd,
      input.systemPrompt,
      input.bridgeToken,
      input.skills,
      input.isolation ?? "",
    ]);
    const existing = this.#entries.get(key);
    if (existing && existing.signature === signature) return existing;
    if (existing) {
      this.#entries.delete(key);
      await existing.session.close().catch(() => undefined);
    }
    // Working in place, the runtime leaves its task marker in the repository: keep it out of
    // the person's git status (a directory that is not a repository is left alone).
    if (!input.isolation)
      await excludeFromStatus(input.cwd, RUNTIME_MARKER_DIR).catch(() => undefined);
    const saved = this.deps.store.sessionFor(input.agent.id, sessionScopeOf(input.run), runtimeId);
    const options: SessionOptions = {
      runId: input.run.id,
      cwd: input.cwd,
      model: input.model,
      effort: input.effort,
      ...(input.agent.serviceTier ? { serviceTier: input.agent.serviceTier } : {}),
      systemPrompt: input.systemPrompt,
      mcpServers: [
        this.#alignServer(input.bridgeToken),
        ...mcp.map((server) =>
          !("command" in server)
            ? server
            : {
                ...server,
                env: {
                  ...server.env,
                  ALIGN_MCP_LEASE_URL: this.deps.bridge.url,
                  ALIGN_MCP_LEASE_TOKEN: input.bridgeToken,
                },
              },
        ),
      ],
      env: { ...agentEnv, ...this.#env(input) },
      resume: saved?.sessionId ?? null,
      resumeWorkDir: saved?.workDir ?? null,
      disabledRuntimeSkills: input.agent.disabledRuntimeSkills ?? [],
      skills: input.skills,
      ...(input.isolation ? { isolation: input.isolation } : {}),
      identity: {
        agentId: stableUuid(`agent\u0000${input.agent.id}`),
        agentName: input.agent.name,
        conversationId: stableUuid(
          `conversation\u0000${input.agent.id}\u0000${sessionScopeOf(input.run)}`,
        ),
      },
    };
    const session = await runtime.openSession(options);
    if (this.#closed) {
      await session.close();
      throw new Error("Session pool is closed");
    }
    const entry: Entry = {
      kind: runtime.kind,
      runtimeId,
      session,
      resumed: Boolean(options.resume),
      signature,
    };
    this.#entries.set(key, entry);
    return entry;
  }

  /**
   * Forgets the Agent's session in this workspace. Called when a turn did not
   * reach its own stop point (cancelled, or the CLI died): the next turn opens
   * a new process and resumes the persisted provider handle instead of writing
   * into one that is no longer listening.
   */
  async drop(agentId: string, sessionScope: string): Promise<void> {
    const key = `${agentId}\u0000${sessionScope}`;
    const entry = this.#entries.get(key);
    if (!entry) return;
    this.#entries.delete(key);
    await entry.session.close().catch(() => undefined);
  }

  /** Ends every live session; the provider handles stay resumable. */
  async closeAll(): Promise<void> {
    this.#closed = true;
    const entries = [...this.#entries.values()];
    this.#entries.clear();
    await Promise.all(entries.map((e) => e.session.close().catch(() => undefined)));
  }

  /** The `align` MCP server, injected the way each runtime prefers (32 §6.4). */
  #alignServer(token: string): McpServerSpec {
    const node = nodeCommand();
    return {
      name: "align",
      command: node.command,
      args: [this.deps.shimPath],
      env: { ...node.env, ALIGN_BRIDGE_URL: this.deps.bridge.url, ALIGN_TOKEN: token },
    };
  }

  /** What the Agent's shell needs to talk back to the product (32 §6.4). */
  #env(input: TurnInput): Record<string, string> {
    return {
      ALIGN_BRIDGE_URL: this.deps.bridge.url,
      ALIGN_TOKEN: input.bridgeToken,
      ALIGN_RUN: input.run.id,
      PATH: `${this.deps.binDir}${delimiter}${process.env.PATH ?? ""}`,
    };
  }
}

/** A UUID-shaped id derived from `seed`, so the same Align identity always names the same Multica one. */
export function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Where a Run's logs and MCP config live (32 §10.3). */
export function runDirOf(store: RunStore, runId: string): string {
  return join(store.dir, "runs", runId);
}
