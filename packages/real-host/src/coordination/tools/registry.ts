import type { ExecutionAssignee } from "@align/contracts";
import type {
  Agent,
  Annotation,
  AppChannelBinding,
  ContextHealthReport,
  ContextResource,
  Area,
  AreaInput,
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardPostInput,
  BoardReadQuery,
  BoardReadResult,
  ChannelPin,
  ChannelPinInput,
  CommandDescriptor,
  GlobalMemoryItem,
  HostText,
  Language,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  Project,
  ProjectNote,
  ReviewFinding,
  ReviewVerdict,
  Run,
  RuntimeInfo,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
  TimelineEvent,
  SayTarget,
  Task,
  TaskInput,
  TaskPatch,
  Understanding,
  UnderstandingSection,
} from "@align/contracts";
import { COMMANDS, commandByName, commandUsage, hostText } from "@align/contracts";

import type { RunStore } from "../../work/run-store.js";
import type { ProposalInput } from "../proposal.js";

/**
 * The command registry of docs/product/32 §7.3. A command is a descriptor
 * (which lives in `@align/contracts` so the CLI, the MCP tool list and
 * `command-guide.md` all render from one list) plus a handler that runs inside
 * the Host. `defineCommand` looks the descriptor up by name, so a handler for
 * a command that is not in the table cannot exist and a command in the table
 * without a handler is caught when the registry is built.
 */

/**
 * One coordinator-level write, as the Host records it (32 §8.2): which Run
 * made it, which command it was, and the `.work/` files it may rewrite.
 */
export interface ChangeRequest {
  readonly runId: string;
  readonly kind: "task.create" | "task.update" | "task.dispatch" | "area.create";
  readonly paths: readonly string[];
}

/** Everything a handler may reach in the Host, injected by `real-host.ts`. */
export interface HostCallbacks {
  project(): Promise<Project | null>;
  tasks(): Promise<readonly Task[]>;
  areas(): Promise<readonly Area[]>;
  agents(): Promise<readonly Agent[]>;
  /** The latest CLI probe results on this machine, read only; absent = not checked. */
  runtimes?(): Promise<readonly RuntimeInfo[]>;
  taskTimeline(taskId: string): Promise<readonly (TimelineEvent & { runId: string })[]>;
  createTask(input: TaskInput): Promise<Task>;
  updateTask(id: string, patch: TaskPatch): Promise<Task>;
  saveArea(input: AreaInput): Promise<Area>;
  dispatch(taskId: string, target?: ExecutionAssignee): Promise<Run>;
  say(target: SayTarget, text: string): Promise<Run>;
  stopRun(runId: string): Promise<void>;
  readFile(path: string): Promise<string>;
  saveChannelPin(input: ChannelPinInput): Promise<ChannelPin>;
  removeChannelPin(pinId: string): Promise<void>;
  pluginApiCatalog(): Promise<PluginRuntimeApiCatalog>;
  boardEntries?(query?: BoardReadQuery): Promise<BoardReadResult>;
  postBoardEntry?(input: BoardPostInput): Promise<BoardEntry>;
  boardClaims?(channelId?: string): Promise<readonly BoardClaim[]>;
  claimBoardPaths?(input: BoardClaimInput): Promise<BoardClaim>;
  /** `note.*`: the project's notes, through the same project content the notes page uses. */
  notes?(): Promise<readonly ProjectNote[]>;
  readNote?(path: string): Promise<string | null>;
  writeNote?(path: string, content: string, expectedContent: string | null): Promise<void>;
  globalMemories?(projectId?: string): Promise<readonly GlobalMemoryItem[]>;
  saveGlobalMemory?(input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem>;
  /** The user's personal apps (`~/.align/apps`); absent on a Host that keeps none. */
  personalApps?(projectId?: string): Promise<readonly PersonalAppView[]>;
  savePersonalApp?(input: SavePersonalAppInput): Promise<PersonalAppView>;
  removePersonalApp?(appId: string): Promise<void>;
  setPersonalAppChannels?(
    appId: string,
    projectId: string,
    channelIds: readonly string[],
  ): Promise<AppChannelBinding>;
  /**
   * `expectedContent` is the bytes the caller read and edited. When given, the
   * Host compares them under its own write lock and refuses with
   * `FILE_CONTENT_CONFLICT` rather than dropping a concurrent edit; omitting it
   * is a last-writer-wins write and is only correct for a file this caller
   * created (`@align/contracts` `Host.writeFile`).
   */
  writeFile(path: string, content: string, expectedContent?: string): Promise<void>;
  /**
   * Append one decision to the decisions file of the node that owns `taskId`
   * (the project's when it is null). The Host owns `.work/decisions/**` — it is
   * in the managed set the candidate-commit gate refuses to carry
   * (`engine/verification.ts`) — so this is the only way a Run may add to it;
   * writing the file from the Run's own tools would either be dropped with the
   * worktree or turn the verification gate red. Absent on a Host that keeps no
   * project content.
   */
  appendDecision?(taskId: string | null, text: string): Promise<{ readonly path: string }>;
  /** `context.*`: the Host-managed writes to `.work/context.yaml`; absent on a Host that keeps none. */
  registerContext?(input: {
    path: string;
    title: string;
    kind?: string;
    exportName?: string;
    owner?: string;
    status?: string;
  }): Promise<ContextResource>;
  archiveContext?(ref: { id?: string; path?: string }): Promise<ContextResource>;
  contextHealth?(): Promise<ContextHealthReport>;
  /** Annotations on the documents a node owns; `brief.get` shows them to the coordinator. */
  annotationsOwnedBy?(areaId: string | null): Promise<readonly Annotation[]>;
  /** 共同理解 (36 §3.3); absent on a Host that keeps none. */
  understanding?(areaId: string | null): Promise<Understanding>;
  updateUnderstanding?(
    areaId: string | null,
    section: UnderstandingSection,
    text: string,
    source: "human" | "agent",
  ): Promise<Understanding>;
  /**
   * Nobody owns this task: ask a person who should (32 §8.1 rule 1). Returns
   * the `assign` Inbox item id.
   */
  askAssign?(taskId: string): Promise<string>;
  /**
   * `plan.propose`: any run submits a candidate, which becomes the proposal
   * Inbox item for the person to review. Throws `ProposalRejected` for a
   * candidate that is not internally consistent (unknown ids, a cycle, …).
   */
  submitProposal?(runId: string, input: ProposalInput): Promise<{ inboxItemId: string }>;
  /**
   * `review.verdict`: keep a reviewer's judgement on the pending candidate of
   * `taskId`. Throws `NO_PENDING_CANDIDATE` when there is nothing to judge.
   */
  recordVerdict?(
    taskId: string,
    input: {
      agentId: string;
      runId: string;
      verdict: ReviewVerdict["verdict"];
      summary: string;
      findings: readonly ReviewFinding[];
    },
  ): Promise<{ candidateRunId: string }>;
  /**
   * Runs one write and records it as an undoable change, with `note(result)`
   * as the `system` message it leaves on the Run. Absent on a Host that keeps
   * no change history, in which case the write simply happens.
   */
  recordChange?<T>(
    request: ChangeRequest,
    work: () => Promise<T>,
    note: (result: T) => string,
  ): Promise<T>;
}

/** The personal-app half of `HostCallbacks`, which the Host core owns. */
export type PersonalAppCallbacks = Pick<
  HostCallbacks,
  "personalApps" | "savePersonalApp" | "removePersonalApp" | "setPersonalAppChannels"
>;

/** What a `task.ask` handler needs from the bridge, which owns the parked calls. */
export interface AskInput {
  readonly runId: string;
  readonly title: string;
  readonly body: string;
  readonly options: readonly string[];
  readonly language: Language;
  readonly taskId: string | null;
  readonly agentId: string;
}

/** Services the AgentBridge itself provides to the handlers. */
export interface BridgeServices {
  ask(input: AskInput): Promise<unknown>;
  /** Record the Run's declared summary, the way `task_done` always has. */
  declareSummary(runId: string, summary: string): void;
  /** `null` when the send is allowed; otherwise the CommandError to raise (a runaway-loop backstop). */
  guardSend(runId: string): CommandError | null;
  /** Count one send by this Run. */
  recordSend(runId: string): void;
  /** The loopback URL the CLI and the MCP shim talk to. */
  url(): string;
}

export interface CommandDeps {
  readonly host: HostCallbacks;
  readonly store: RunStore;
  readonly bridge: BridgeServices;
}

export interface CommandContext {
  readonly runId: string | null;
  readonly agentId: string | null;
  readonly taskId: string | null;
  readonly agentName: string;
  readonly language: Language;
  readonly project: Project | null;
  readonly deps: CommandDeps;
}

export type CommandArgs = Readonly<Record<string, unknown>>;

export interface Command {
  readonly descriptor: CommandDescriptor;
  handler(ctx: CommandContext, args: CommandArgs): Promise<unknown>;
}

/**
 * An error a command returns to its caller: a sentence and what to do about
 * it. `code` is machine-readable (`bad_args`, `unknown_command`, …).
 */
export class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly hint: string,
  ) {
    super(message);
    this.name = "CommandError";
  }
}

export function defineCommand(input: {
  name: string;
  handler(ctx: CommandContext, args: CommandArgs): Promise<unknown>;
}): Command {
  const descriptor = commandByName(input.name);
  if (!descriptor) throw new Error(`no descriptor for command ${input.name}`);
  return { descriptor, handler: input.handler };
}

export class CommandRegistry {
  readonly #byName = new Map<string, Command>();
  readonly #byMcpName = new Map<string, Command>();

  constructor(commands: readonly Command[]) {
    for (const command of commands) {
      this.#byName.set(command.descriptor.name, command);
      this.#byMcpName.set(command.descriptor.mcpName, command);
    }
  }

  get commands(): readonly Command[] {
    return [...this.#byName.values()];
  }

  /** The descriptors that have a handler, in the table's own order. Every run sees the same list. */
  descriptors(): readonly CommandDescriptor[] {
    return COMMANDS.filter((d) => this.#byName.has(d.name));
  }

  /** Command names in the table that no handler implements. */
  missing(all: readonly CommandDescriptor[]): readonly string[] {
    return all.filter((d) => !this.#byName.has(d.name)).map((d) => d.name);
  }

  async run(ctx: CommandContext, name: string, args: CommandArgs): Promise<unknown> {
    const text = hostText(ctx.language);
    const command = this.#byName.get(name) ?? this.#byMcpName.get(name);
    if (!command)
      throw new CommandError(
        "unknown_command",
        text.errors.unknownCommand(name),
        text.hints.unknownCommand,
      );
    return command.handler(ctx, args);
  }
}

/**
 * A write the person can see and undo, when there is a Run to attach it to and
 * a Host that keeps change records; otherwise just the write.
 */
export function recorded<T>(
  ctx: CommandContext,
  input: { kind: ChangeRequest["kind"]; paths: readonly string[] },
  work: () => Promise<T>,
  note: (result: T) => string,
): Promise<T> {
  const host = ctx.deps.host;
  if (!ctx.runId || !host.recordChange) return work();
  return host.recordChange({ runId: ctx.runId, kind: input.kind, paths: input.paths }, work, note);
}

// ── argument coercion ──────────────────────────────────────────────────
// Args arrive from JSON (MCP) or from commander (CLI); both may leave a value
// out, and a CLI flag with no value arrives as `true`.

export function str(value: unknown): string {
  return typeof value === "string"
    ? value
    : value === undefined || value === null
      ? ""
      : String(value);
}

export function optionalStr(value: unknown): string | undefined {
  const out = str(value).trim();
  return out ? out : undefined;
}

export function num(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number(str(value));
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(str);
  const single = optionalStr(value);
  return single ? [single] : [];
}

/**
 * A required argument, or a `bad_args` error whose hint is the command's own
 * usage line — rendered from the same descriptor the CLI help comes from.
 */
export function required(
  text: HostText,
  descriptor: CommandDescriptor,
  args: CommandArgs,
  name: string,
): string {
  const value = str(args[name]).trim();
  if (!value)
    throw new CommandError("bad_args", text.errors.missingArgument(name), commandUsage(descriptor));
  return value;
}
