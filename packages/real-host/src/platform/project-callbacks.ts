import type { ExecutionAssignee } from "@align/contracts";
import type {
  Agent,
  Annotation,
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
  GlobalMemoryItem,
  PluginRuntimeApiCatalog,
  Project,
  ProjectNote,
  Run,
  SaveGlobalMemoryInput,
  SayTarget,
  Task,
  TaskInput,
  TaskPatch,
  TimelineEvent,
  Understanding,
  UnderstandingSection,
} from "@align/contracts";

import type { RegisterContextInput } from "../work/context-register.js";
import type { HostCallbacks, PersonalAppCallbacks } from "../coordination/tools/registry.js";

/**
 * The project methods the Agent's callback surface is built from, named
 * explicitly so the builder below is the only place that maps them and a test
 * can drive the same one production does. `ProjectHost` satisfies this.
 */
export interface CallbackProject {
  readonly repoRoot: string;
  project(): Promise<Project | null>;
  tasks(): Promise<readonly Task[]>;
  areas(): Promise<readonly Area[]>;
  agents(): Promise<readonly Agent[]>;
  taskTimeline(taskId: string): Promise<readonly (TimelineEvent & { runId: string })[]>;
  createTask(input: TaskInput): Promise<Task>;
  updateTask(id: string, patch: TaskPatch): Promise<Task>;
  saveArea(input: AreaInput): Promise<Area>;
  dispatch(taskId: string, agentId?: ExecutionAssignee): Promise<Run>;
  say(target: SayTarget, text: string): Promise<Run>;
  stopRun(runId: string): Promise<void>;
  readFile(path: string): Promise<string>;
  listProjectNotes(expectedRepoRoot: string): Promise<readonly ProjectNote[]>;
  readProjectContent(path: string, expectedRepoRoot: string): Promise<string | null>;
  writeProjectContent(
    path: string,
    content: string,
    expectedRepoRoot: string,
    expectedContent: string | null,
  ): Promise<void>;
  saveChannelPin(input: ChannelPinInput, expectedRepoRoot?: string): Promise<ChannelPin>;
  removeChannelPin(pinId: string, expectedRepoRoot?: string): Promise<void>;
  writeFile(
    path: string,
    content: string,
    expectedRepoRoot?: string,
    expectedContent?: string,
  ): Promise<void>;
  appendDecision(taskId: string | null, text: string): Promise<{ readonly path: string }>;
  registerContext(input: RegisterContextInput): Promise<ContextResource>;
  archiveContext(ref: { id?: string; path?: string }): Promise<ContextResource>;
  contextHealth(): Promise<ContextHealthReport>;
  annotationsOwnedBy(areaId: string | null): Promise<readonly Annotation[]>;
  understanding(areaId: string | null): Promise<Understanding>;
  updateUnderstanding(
    areaId: string | null,
    section: UnderstandingSection,
    text: string,
    source: "human" | "agent",
  ): Promise<Understanding>;
  boardEntries(query?: BoardReadQuery): Promise<BoardReadResult>;
  postBoardEntry(input: BoardPostInput): Promise<BoardEntry>;
  boardClaims(channelId?: string): Promise<readonly BoardClaim[]>;
  claimBoardPaths(input: BoardClaimInput): Promise<BoardClaim>;
}

/**
 * What the command registry may do to one project (32 §7.3). Everything here
 * is a project method, so a command can have no effect the UI could not have;
 * `askAssign` and `recordChange` are the Host's own and are injected, because
 * they need the project's `CoreDeps` rather than its public surface.
 *
 * `writeFile` carries the caller's `expectedContent` through as the Host's
 * fourth argument — the compare-and-set that turns a concurrent edit into
 * `FILE_CONTENT_CONFLICT` instead of a dropped paragraph.
 */
export function projectCallbacks(
  project: CallbackProject,
  own: Pick<
    HostCallbacks,
    "askAssign" | "recordChange" | "runtimes" | "submitProposal" | "recordVerdict"
  > &
    PersonalAppCallbacks & {
      pluginApiCatalog?: () => Promise<PluginRuntimeApiCatalog>;
      globalMemories?: (projectId?: string) => Promise<readonly GlobalMemoryItem[]>;
      saveGlobalMemory?: (input: SaveGlobalMemoryInput) => Promise<GlobalMemoryItem>;
    },
): HostCallbacks {
  const { pluginApiCatalog, globalMemories, saveGlobalMemory, ...rest } = own;
  return {
    project: () => project.project(),
    tasks: () => project.tasks(),
    areas: () => project.areas(),
    agents: () => project.agents(),
    taskTimeline: (taskId) => project.taskTimeline(taskId),
    createTask: (input) => project.createTask(input),
    updateTask: (id, patch) => project.updateTask(id, patch),
    saveArea: (input) => project.saveArea(input),
    dispatch: (taskId, agentId) => project.dispatch(taskId, agentId),
    say: (target, text) => project.say(target, text),
    stopRun: (runId) => project.stopRun(runId),
    readFile: (path) => project.readFile(path),
    notes: () => project.listProjectNotes(project.repoRoot),
    readNote: (path) => project.readProjectContent(path, project.repoRoot),
    writeNote: (path, content, expected) =>
      project.writeProjectContent(path, content, project.repoRoot, expected),
    saveChannelPin: (input) => project.saveChannelPin(input, project.repoRoot),
    removeChannelPin: (pinId) => project.removeChannelPin(pinId, project.repoRoot),
    pluginApiCatalog:
      pluginApiCatalog ??
      (async () => ({
        version: "1",
        slots: [],
        hostMethods: [],
        guestGlobal: "window.alignApp" as const,
        typesDts: "",
      })),
    boardEntries: (query) => project.boardEntries(query),
    postBoardEntry: (input) => project.postBoardEntry(input),
    boardClaims: (channelId) => project.boardClaims(channelId),
    claimBoardPaths: (input) => project.claimBoardPaths(input),
    ...(globalMemories ? { globalMemories } : {}),
    ...(saveGlobalMemory ? { saveGlobalMemory } : {}),
    writeFile: (path, content, expectedContent) =>
      project.writeFile(path, content, project.repoRoot, expectedContent),
    appendDecision: (taskId, text) => project.appendDecision(taskId, text),
    registerContext: (input) => project.registerContext(input),
    archiveContext: (ref) => project.archiveContext(ref),
    contextHealth: () => project.contextHealth(),
    annotationsOwnedBy: (areaId) => project.annotationsOwnedBy(areaId),
    understanding: (areaId) => project.understanding(areaId),
    updateUnderstanding: (areaId, section, text, source) =>
      project.updateUnderstanding(areaId, section, text, source),
    ...rest,
  };
}
