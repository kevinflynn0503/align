import type {
  Agent,
  Area,
  AreaInput,
  ChannelPin,
  GlobalMemoryItem,
  PlanningConfig,
  Project,
  RepoKind,
  RuntimeInfo,
  Task,
  TaskInput,
  TurnOptions,
} from "@align/contracts";
import { nodeCommand } from "../node-runtime.js";

import type { AgentBridge } from "../agent-bridge.js";
import type { RunStore } from "../../work/run-store.js";
import type { RuntimeRegistry } from "../../runtime/index.js";

/** Internal Node entry points use the Host's selected runtime. */
export function nodeExecutable(): string {
  return nodeCommand().command;
}

/**
 * How the Engine reads the documents a `.work` node registers: repo-relative
 * paths in, their text out. The project layer decides where they live and
 * which paths a Run may see; the Engine only asks for what the node chain
 * names (coordination.md §2).
 */
export interface ContextReader {
  /** Root-first contents of the files that exist and hold text; the rest are left out. */
  readContext(paths: readonly string[]): Promise<{ path: string; content: string }[]>;
  /** Of `paths`, the ones that are not files in the repository any more. */
  missing(paths: readonly string[]): Promise<string[]>;
  adoptedContext?(
    workIds: readonly string[],
  ): Promise<{ path: string; content: string; replacePath?: string | undefined }[]>;
}

export interface EngineDeps {
  context: ContextReader;
  store: RunStore;
  bridge: AgentBridge;
  /** Which runtime drives which Agent (32 §5.2). */
  runtimes: RuntimeRegistry;
  /** Absolute path of the compiled mcp-stdio.js shim. */
  shimPath: string;
  /** `<stateDir>/bin`, prepended to the child's PATH (32 §6.4). */
  binDir: string;
  /** `<stateDir>/skills`, the user Skill library shared across projects. */
  skillLibraryDir?: string;
  project: () => Project;
  /** Fresh settings read at an execution boundary; bypass a watcher's eventual refresh. */
  readProject?: () => Promise<Project>;
  managedPaths?: () => Promise<readonly string[]>;
  isPreviewLeased?: (path: string) => boolean;
  areas: () => Promise<readonly Area[]>;
  channelPins?: (channelId?: string) => Promise<readonly ChannelPin[]>;
  globalMemories?: (projectId?: string) => Promise<readonly GlobalMemoryItem[]>;
  tasks: () => Promise<Task[]>;
  agents: () => Promise<readonly Agent[]>;
  /**
   * The latest CLI probe results on this machine, read only — assembling a
   * prompt never starts a probe. Absent: every member reads as not checked.
   */
  runtimeStatus?: () => Promise<readonly RuntimeInfo[]>;
  /**
   * The read-only digest of what the repository already holds (commits, branches,
   * TODOs, local CLI conversations) for the sources `planning` names; empty when
   * there is nothing to inherit. Absent on a Host that collects none.
   */
  inheritance?: (planning: PlanningConfig) => Promise<string>;
  /** Whether the repository holds a codebase or next to nothing; absent = a codebase. */
  repoKind?: () => Promise<RepoKind>;
  setTaskStatus: (taskId: string, status: Task["status"]) => Promise<void>;
  saveArea: (input: AreaInput) => Promise<Area>;
  createTask: (input: TaskInput) => Promise<Task>;
}

/**
 * Model and effort a turn actually uses: the per-turn override when given,
 * else the Agent's own setting. Recorded on the Run so the UI can show it.
 */
export function turnSettings(
  base: { readonly model: string; readonly effort: string },
  options?: TurnOptions,
): { model: string; effort: string } {
  return { model: options?.model ?? base.model, effort: options?.effort ?? base.effort };
}
