import type { Host } from "./host.js";

/**
 * Which `Host` members travel as a named call, written down once
 * (docs/product/32 §10.5). Every layer between the renderer and the Host
 * derives its own list from this one: the RPC `CALL_METHODS`, the main
 * process's allow-list, the renderer's proxy and the RPC client. The list used
 * to be kept by hand in four places, and an entry missing from one of them
 * removed a feature from the packaged app while it kept working in the
 * development browser — which is how 共同理解 went missing.
 *
 * Order follows the `Host` interface's own declaration order so the two read
 * side by side; nothing depends on it.
 */
export const HOST_METHODS = [
  "mcpServers",
  "runtimeMcp",
  "saveMcpServer",
  "removeMcpServer",
  "checkMcpServer",
  "agentMcp",
  "setAgentMcp",
  "project",
  "areas",
  "tasks",
  "agents",
  "projectPeople",
  "createProjectPerson",
  "updateProjectPerson",

  "runs",
  "workspaces",
  "inbox",
  "reviews",
  "tables",
  "annotations",
  "contextResources",
  "readContextAsset",
  "platformDiagnostics",
  "openPreview",
  "previewStatus",
  "closePreview",
  "taskTimeline",
  "openProject",
  "proposeTree",
  "readOnboarding",
  "saveOnboarding",
  "importOnboarding",
  "bootstrapOnboarding",
  "refreshOnboarding",
  "acceptProposal",
  "updateProject",
  "projectTemplates",
  "projectConfiguration",
  "saveProjectNavigation",
  "createTask",
  "deleteTask",
  "deleteArea",
  "updateTask",
  "saveArea",
  "saveAgent",
  "updateAgent",
  "usageSummary",
  "agentActivitySnapshot",
  "agentActivityHistory",
  "skillCatalog",
  "runtimeSkills",
  "skillLibrary",
  "addSkill",
  "previewSkillUpdate",
  "applySkillUpdate",
  "rollbackSkill",
  "removeSkill",
  "skillFile",
  "revertAlignChange",
  "saveTable",
  "saveRow",
  "deleteRow",
  "rowToTask",
  "saveAnnotation",
  "deleteAnnotation",
  "createCanvas",
  "renameCanvas",
  "deleteCanvas",
  "unregisterContext",
  "registerContext",
  "repoFilePaths",
  "readProjectContent",
  "writeProjectContent",
  "listProjectNotes",
  "createProjectCanvas",
  "renameProjectNote",
  "deleteProjectNote",
  "importProjectMaterial",
  "addProjectImage",
  "readProjectImage",
  "readRunFile",
  "listConversations",
  "saveConversation",
  "archiveConversation",
  "sendConversation",
  "conversationTimeline",
  "conversationTurnInput",
  "publishConversationResult",
  "listConversationResults",
  "readContentVersion",
  "captureContentVersion",
  "listContentVersions",
  "workMaterials",
  "supervisionSnapshot",
  "adoptContentVersion",
  "dispatch",
  "stopRun",
  "resumeRun",
  "say",
  "resolveInbox",
  "understanding",
  "updateUnderstanding",
  "merge",
  "recheckReview",
  "reject",
  "listFiles",
  "repoKind",
  "repoConversations",
  "readFile",
  "writeFile",
  "fileHistory",
  "readFileAt",
  "gitBranches",
  "gitCommits",
  "gitCommitChanges",
  "openInTerminal",
  "recentProjects",
  "forgetProject",
  "suggestedRepositories",
  "frontDesk",
  "saveFrontDesk",
  "frontDeskConversation",
  "projectChannels",
  "cloneRepository",
  "initRepository",
  "workspaceUsage",
  "cleanWorkspaces",
  "restoreWorkspace",
  "remoteUrl",
  "runtimes",
  "probeRuntimes",
  "setRuntimeBinary",
  "setRuntimeEnv",
  "channelPins",
  "saveChannelPin",
  "removeChannelPin",
  "personalApps",
  "savePersonalApp",
  "importDshPlugin",
  "removePersonalApp",
  "setPersonalAppChannels",
  "pluginApiCatalog",
  "personalAppRequest",
  "globalMemories",
  "saveGlobalMemory",
  "removeGlobalMemory",
  "seedStarterMemory",
  "boardEntries",
  "postBoardEntry",
  "boardClaims",
  "claimBoardPaths",
  "releaseBoardClaim",
] as const;

export type HostMethod = (typeof HOST_METHODS)[number];

/**
 * For guarding a name that arrived from outside — an IPC argument, an RPC
 * request — which is why it takes a `string` and not a `HostMethod`.
 */
export const HOST_METHOD_SET: ReadonlySet<string> = new Set<string>(HOST_METHODS);

/**
 * The `Host` members that are not named calls. `subscribe` and `runStream`
 * have channels of their own (a push, and a stream); the three pickers are
 * answered by the desktop shell itself, not by the Host behind it.
 */
export const HOST_NON_CALL_MEMBERS = [
  "subscribe",
  "runStream",
  "pickDirectory",
  "pickSkillArchive",
  "pickPdfMaterial",
  "openProjectWindow",
] as const;

export type HostNonCallMember = (typeof HOST_NON_CALL_MEMBERS)[number];

/**
 * The exhaustiveness the four hand-kept copies never had, in both directions:
 * a `Host` member listed nowhere, and a name listed here that `Host` does not
 * declare, are both `tsc` errors. `Empty<T>` only accepts `never`, so the
 * leftover union is what the error message names.
 */
type Empty<T extends never> = T;
type _EveryHostMemberIsAccountedFor = Empty<Exclude<keyof Host, HostMethod | HostNonCallMember>>;
type _EveryListedMethodIsAHostMember = Empty<Exclude<HostMethod, keyof Host>>;
type _EveryNonCallMemberIsAHostMember = Empty<Exclude<HostNonCallMember, keyof Host>>;

/**
 * Every named call as a required member with the signature `Host` gives it.
 * A layer that generates its forwards states which subset it covers as
 * `Pick<HostCallSurface, …>`, so a name it forgot is a type error there rather
 * than an absent method the UI reads as "this Host cannot do it".
 */
export type HostCallSurface = { [K in HostMethod]: NonNullable<Host[K]> };

/**
 * Drops trailing `undefined` arguments before a call crosses a process
 * boundary. It has to happen: `JSON.stringify` turns an `undefined` array item
 * into `null`, and the far side asks `expectedRepoRoot !== undefined` — so an
 * omitted optional argument sent as `undefined` arrives as a repo root that
 * matches nothing and the call is refused as a stale one. An `undefined`
 * between two given arguments is kept, because dropping it would shift the
 * ones after it.
 */
export function trimTrailingUndefined(args: readonly unknown[]): unknown[] {
  let end = args.length;
  while (end > 0 && args[end - 1] === undefined) end -= 1;
  return args.slice(0, end);
}

/**
 * The pure forwards of one layer, built from the list instead of written out:
 * each method hands its arguments to `invoke` under its own name, trimmed. A
 * layer keeps by hand only what is not a pure forward.
 */
export function hostCallForwards<K extends HostMethod>(
  methods: readonly K[],
  invoke: (method: K, args: readonly unknown[]) => unknown,
): Pick<HostCallSurface, K> {
  const surface: Record<string, unknown> = {};
  for (const method of methods)
    surface[method] = (...args: unknown[]) => invoke(method, trimTrailingUndefined(args));
  return surface as Pick<HostCallSurface, K>;
}
