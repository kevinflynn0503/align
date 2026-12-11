import type {
  NativeSkillRef,
  RuntimeModelOption,
  StopReason,
  TimelineEvent,
} from "@align/contracts";

/** The stop point of a turn belongs to the timeline vocabulary (32 §10.4). */
export type { StopReason };

/** Driver facts are shared with contracts; provider identity remains in the catalog. */
export type RuntimeKind = import("@align/contracts").RuntimeKind;

/** What the agent runtime reported about a CLI on this machine. */
export interface RuntimeHealth {
  readonly kind: RuntimeKind;
  /** Catalog key, e.g. `claude`, `codex`, `opencode`. */
  readonly key: string;
  readonly status: "ready" | "missing" | "error";
  readonly version?: string;
  /** Human sentence for the settings page. */
  readonly message?: string;
  readonly models?: readonly string[];
  readonly modelCatalog?: readonly RuntimeModelOption[];
  readonly efforts?: readonly string[];
}

export type McpServerSpec =
  | {
      readonly transport?: "stdio";
      readonly name: string;
      readonly command: string;
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string>>;
      readonly envRefs?: readonly string[];
      readonly nativeConfig?: Readonly<Record<string, unknown>>;
    }
  | {
      readonly transport: "http" | "sse";
      readonly name: string;
      readonly url: string;
      readonly headerEnvRefs?: Readonly<Record<string, string>>;
      readonly headers?: Readonly<Record<string, string>>;
      readonly nativeConfig?: Readonly<Record<string, unknown>>;
    };

/**
 * Where a child's process group is written down while it runs, so a later Host
 * generation can sweep what it left behind (32 §4.5). The `RunStore` is the
 * implementation; a caller only ever registers and releases.
 */
export interface ProcessRegistry {
  registerProcess(pgid: number, runId: string): void;
  releaseProcess(pgid: number): void;
}

export interface SessionOptions {
  readonly disabledRuntimeSkills?: readonly NativeSkillRef[];
  /** The Agent's skills for this session, inline; the daemon installs them where its CLI reads skills. */
  readonly skills?: readonly SkillInput[];
  /**
   * `worktree`: the work runs in its own git worktree of the repository at `cwd`
   * and is delivered as a branch (`TurnResult.branch`); absent: in `cwd` itself.
   */
  readonly isolation?: "worktree";
  /**
   * Who is talking in which conversation, stable across Runs: turns of one
   * conversation continue one provider session and one worktree branch.
   */
  readonly identity?: {
    readonly agentId: string;
    readonly agentName: string;
    readonly conversationId: string;
  };
  readonly runId: string;
  readonly cwd: string;
  /** `""` = provider default. */
  readonly model: string;
  /** `""` = provider default. */
  readonly effort: string;
  /** Runtime-native execution tier scoped to `model` (e.g. Codex Speed); `""` = default. */
  readonly serviceTier?: string;
  /** Layered system prompt (32 §6.2); the daemon writes it where the CLI reads instructions. */
  readonly systemPrompt: string;
  readonly mcpServers: readonly McpServerSpec[];
  /** Extra environment for the child (ALIGN_* variables, PATH with the shim). */
  readonly env: Readonly<Record<string, string>>;
  /** Provider session handle to continue, or `null` for a fresh one. */
  readonly resume: string | null;
  /** Where that session last ran, as the daemon reported it (`prior_work_dir`). */
  readonly resumeWorkDir?: string | null;
}

/** One skill as a CLI reads it: `SKILL.md` text plus its supporting files. */
export interface SkillInput {
  readonly name: string;
  readonly description: string;
  readonly content: string;
  readonly files: readonly { readonly path: string; readonly content: string }[];
}

export interface TurnResult {
  readonly stop: StopReason;
  /** The branch holding the work of an `isolation: "worktree"` session, when it changed anything. */
  readonly branch?: string;
  /** Provider session handle after this turn (persist it on the session row). */
  readonly sessionId: string | null;
  /** The directory the daemon ran the session in; a later turn resumes from there. */
  readonly workDir?: string;
  /** The agent's last message text, for summaries. */
  readonly finalText: string;
  /** Present when `stop` is `error`. */
  readonly error?: string;
  /** Text steered into the turn that the agent never received; the caller sends it as the next turn. */
  readonly unsent?: readonly string[];
}

export interface PromptInput {
  readonly text: string;
  /** Absolute local image paths selected for this turn. */
  readonly images?: readonly {
    readonly path: string;
    readonly detail?: "auto" | "low" | "high" | "original";
  }[];
  /** Other files the person attached to this turn, by absolute local path. */
  readonly files?: readonly {
    readonly path: string;
    readonly name?: string;
    readonly contentType?: string;
  }[];
  /** Where files the agent hands over this turn are stored (the Run's own directory). */
  readonly outputDir?: string;
}

export type EventSink = (event: TimelineEvent) => void;

export class RuntimeInputUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuntimeInputUnavailable";
  }
}

export interface AgentSession {
  /** Provider session handle, once known. */
  readonly id: string | null;
  /** One turn: send the prompt, stream events into `sink`, resolve at the stop point. */
  prompt(input: PromptInput, sink: EventSink): Promise<TurnResult>;
  /**
   * Deliver text while a turn is running: injected into the live session where
   * the daemon can, otherwise queued as the next turn's input.
   */
  steer(text: string): Promise<void>;
  /** Interrupt the current turn; the pending `prompt` resolves with `cancelled`. */
  cancel(): Promise<void>;
  /** End the session; the session handle stays valid for `resume`. */
  close(): Promise<void>;
}

export interface AgentRuntime {
  readonly kind: RuntimeKind;
  readonly key: string;
  readonly supportsImages?: boolean;
  probe(): Promise<RuntimeHealth>;
  openSession(options: SessionOptions): Promise<AgentSession>;
}

/** What a CLI finds on this machine by itself, as the daemon reports it (`handleLocalSkillList`). */
export interface LocalInventory {
  readonly skills: readonly {
    readonly key: string;
    readonly name: string;
    readonly description?: string;
    /** Absolute, or under the home directory as `~/…`. */
    readonly source_path: string;
    readonly provider: string;
    readonly root?: string;
    readonly plugin?: string;
    readonly can_disable?: boolean;
    readonly file_count: number;
  }[];
  readonly supported: boolean;
  readonly mcpServers: readonly {
    readonly name: string;
    readonly transport?: string;
    readonly source?: string;
    readonly enabled: boolean;
  }[];
  readonly mcpSupported: boolean;
}

/**
 * What runs the CLIs (Multica's daemon in the Host): one runtime per catalog
 * entry, the CLIs' own inventory, and a restart when a CLI's path changed.
 */
export interface RuntimeDriver {
  runtime(entry: import("./catalog.js").RuntimeEntry): AgentRuntime;
  inventory(provider: string): Promise<LocalInventory | null>;
  restart(): Promise<void>;
}

/** Where the CLI's own skills and MCP servers come from. */
export type InventorySource = Pick<RuntimeDriver, "inventory">;
