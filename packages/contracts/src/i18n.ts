import type { Language } from "./objects.js";

/*
 * Every sentence the Host itself authors for the Agent or the person, in both
 * languages, so a Host implementation never carries a literal of its own.
 * Prompt fragments live next to the prompt template (real-host/prompt.ts);
 * the mock's scripted agent lines live in mock/strings.ts. User-authored
 * text (titles, instructions, documents) is never translated.
 */

export interface HostText {
  /** Descriptions of the five MCP tools, as the Agent reads them in `tools/list`. */
  readonly tools: {
    readonly task_get: string;
    readonly task_progress: string;
    readonly task_ask: string;
    readonly task_done: string;
    readonly task_note: string;
  };
  /** Run events, Inbox items and other texts the Host writes into a Run. */
  readonly events: {
    skippedDocs(paths: readonly string[]): string;
    /** Default human message opening a proposal Run when the brief is empty. */
    readonly proposalRequest: string;
    readonly noProposal: string;
    readonly proposalTitle: string;
    readonly proposalBody: string;
    readonly proposalInInbox: string;
    readonly cliFailed: string;
    /** The turn ended cleanly but the Agent said nothing, ran nothing and changed nothing. */
    readonly emptyTurn: string;
    readonly finished: string;
    readonly stoppedByUser: string;
    readonly merged: string;
    rejected(reason: string): string;
    rejectFollowUp(reason: string): string;
    mergeConflictTitle(branch: string): string;
    readonly mergeConflictBody: string;
    cannotStart(executable: string, message: string): string;
    error(message: string): string;
    noteFrom(agentName: string, taskTitle: string, text: string): string;
    noteUndelivered(taskId: string, text: string): string;
    readonly askDefaultTitle: string;
    readonly askTimedOut: string;
    /** Watchdog question when a turn has produced nothing for `minutes` (32 §4.5). */
    readonly stalledTitle: string;
    stalledBody(minutes: number): string;
    readonly stalledStop: string;
    stalledWait(minutes: number): string;
    runTimedOut(hours: number): string;
    queued(ahead: number): string;
    /** Messages sent while a turn ran that the Run ended without delivering. */
    undelivered(texts: readonly string[]): string;
    readonly resumeFollowUp: string;
    /** The same for a chat Run, which has no task to look up. */
    readonly resumeChatFollowUp: string;
    /** `resumeRun` on a Run that is not `interrupted`. */
    readonly notResumable: string;
    /** What a coordinator's Run says on the timeline about a write it just made (32 §8.2). */
    taskCreated(id: string, title: string): string;
    taskUpdated(id: string, title: string): string;
    taskDispatched(id: string, agentName: string): string;
    areaCreated(id: string, title: string): string;
    readonly changeReverted: string;
    /** Inbox `assign`: a task was woken and nobody owns it (32 §8.1 rule 1). */
    assignTitle(taskTitle: string): string;
    readonly assignBody: string;
    /** `project.setup` in a fresh worktree: one line before each command, one on a failure. */
    workspaceSetup(command: string): string;
    workspaceSetupFailed(command: string, exitCode: number, tail: string): string;
  };
  /** Errors thrown to the person (or returned to the Agent through a tool). */
  readonly errors: {
    readonly notGitRepo: string;
    readonly noProject: string;
    readonly fileProjectChanged: string;
    agentBusy(name: string): string;
    readonly taskAlreadyRunning: string;
    readonly deleteChildrenFirst: string;
    readonly moveTasksFirst: string;
    readonly createAreaFirst: string;
    archived(name: string): string;
    readonly noOwner: string;
    unknownTask(id: string): string;
    unknownArea(id: string): string;
    /** A command the connected Host cannot serve (no understanding store, …). */
    readonly unsupportedHere: string;
    readonly workflowReadOnly: string;
    workflowInvalid(detail: string): string;
    contextAssetUnavailable(detail: string): string;
    badSection(allowed: string): string;
    unknownRun(id: string): string;
    unknownAgent(id: string): string;
    unknownInboxItem(id: string): string;
    unknownTable(id: string): string;
    unknownRow(id: string): string;
    readonly noReview: string;
    mergeConflict(files: readonly string[]): string;
    readonly pathEscapes: string;
    readonly runInactive: string;
    unknownTool(name: string): string;
    unknownCommand(name: string): string;
    missingArgument(name: string): string;
    sendLoopLimit(limit: number): string;
    readonly writeOutsideAlign: string;
    readonly notConnected: string;
    readonly noTaskForRun: string;
    unknownChange(id: string): string;
  };
  /**
   * The second half of an error: what the caller can do instead. Every command
   * error carries one (32 §7.2, "错误带 hint").
   */
  readonly hints: {
    readonly unknownCommand: string;
    readonly sendLoopLimit: string;
    readonly writeOutsideAlign: string;
    readonly notConnected: string;
    readonly noTaskForRun: string;
  };
  /** Initial contents of files the Host creates for a node. */
  readonly files: {
    readonly decisionsHeading: string;
  };
}

const zh: HostText = {
  tools: {
    task_get: "读取当前任务：标题、验收条件、所属节点链的上下文文件、项目检查命令。",
    task_progress: "报告一句进度，会出现在任务时间线和团队面板上。",
    task_ask:
      "向人提问。会阻塞直到人回答。options 可选，人也可以自由作答，答案原文在 answer 中返回。",
    task_done:
      "声明完成并给出总结（改了什么、怎么验证、风险）。不要自行提交；工作目录里的改动会被收集成候选提交交给人审查。",
    task_note: "给另一个任务留言（例如接口约定、需要对方配合的事），对方的负责人会在时间线看到。",
  },
  events: {
    skippedDocs: (paths) => `跳过找不到的注册文档：${paths.join("、")}`,
    proposalRequest: "阅读仓库，提议工作树与任务。",
    noProposal: "没有得到可解析的提案。",
    proposalTitle: "首次工作树提案",
    proposalBody: "根据仓库结构提议的节点与任务。",
    proposalInInbox: "提案已进入收件箱。",
    cliFailed: "CLI 非正常退出，没有产出。",
    emptyTurn:
      "Agent 没有说话、没有调用工具、也没有改文件就结束了；多半是它的模型或账号出了问题，看看 stderr.log。",
    finished: "执行结束。",
    stoppedByUser: "已由用户停止。",
    merged: "已合并到 main。",
    rejected: (reason) => `审查打回：${reason}`,
    rejectFollowUp: (reason) => `上一轮被审查打回，原因：${reason}\n请针对该原因修改。`,
    mergeConflictTitle: (branch) => `合并 ${branch} 时冲突`,
    mergeConflictBody: "已中止合并，主目录未改动。可以让该 Agent 基于最新 main 重做，或手工解决。",
    cannotStart: (executable, message) => `无法启动 ${executable}: ${message}`,
    error: (message) => `错误：${message}`,
    noteFrom: (agentName, taskTitle, text) => `来自 ${agentName}（任务 ${taskTitle}）：${text}`,
    noteUndelivered: (taskId, text) => `留言给 ${taskId}（对方尚无执行记录）：${text}`,
    askDefaultTitle: "需要你的决定",
    askTimedOut: "没有等到回答，请自行决定或稍后再问。",
    stalledTitle: "Agent 似乎卡住了",
    stalledBody: (minutes) => `这一轮已经 ${minutes} 分钟没有任何动静。`,
    stalledStop: "停止",
    stalledWait: (minutes) => `再等 ${minutes} 分钟`,
    runTimedOut: (hours) => `执行超过 ${hours} 小时上限，已停止。`,
    queued: (ahead) => `排队中：前面还有 ${ahead} 个`,
    undelivered: (texts) =>
      `这次执行结束前没有送达的追加消息，请重新发送：\n${texts.map((t) => `- ${t}`).join("\n")}`,
    resumeFollowUp: "继续上次的工作；先用 align task get 看看进展。",
    resumeChatFollowUp: "刚才的回答被 Host 重启打断了，请接着说完。",
    notResumable: "只有被 Host 重启中断的执行可以续跑",
    taskCreated: (id, title) => `创建了任务 ${id}「${title}」`,
    taskUpdated: (id, title) => `修改了任务 ${id}「${title}」`,
    taskDispatched: (id, agentName) => `把任务 ${id} 派给了 ${agentName}`,
    areaCreated: (id, title) => `创建了节点 ${id}「${title}」`,
    changeReverted: "已撤销这次写入。",
    assignTitle: (taskTitle) => `「${taskTitle}」还没有负责人`,
    assignBody: "选一个 Agent 接手，它会被写进任务并立即派发。",
    workspaceSetup: (command) => `正在准备工作区：${command}`,
    workspaceSetupFailed: (command, exitCode, tail) =>
      `工作区准备命令失败（退出码 ${exitCode}）：${command}${tail ? `\n${tail}` : ""}`,
  },
  errors: {
    workflowReadOnly: "当前项目尚不支持这项操作；工作节点、表格和已登记文档可以在界面中维护。",
    workflowInvalid: (detail) => `项目资料无法读取：${detail}`,
    contextAssetUnavailable: (detail) => `图片无法读取：${detail}`,
    notGitRepo: "所选目录不是 Git 仓库",
    noProject: "没有打开的项目",
    fileProjectChanged: "项目已切换，原项目的草稿已保留，请返回原项目后继续保存。",
    agentBusy: (name) => `${name} 正在执行另一个任务`,
    taskAlreadyRunning: "该任务已在执行",
    deleteChildrenFirst: "先删除或移动子节点",
    moveTasksFirst: "先移动该节点下的任务",
    createAreaFirst: "先创建一个节点",
    archived: (name) => `${name} 已归档，请先恢复或改派其他 Agent`,
    noOwner: "该任务没有负责人，请先指定一个 Agent",
    unknownTask: (id) => `找不到任务 ${id}`,
    unknownArea: (id) => `找不到节点 ${id}`,
    unsupportedHere: "这个 Host 不支持这条命令",
    badSection: (allowed) => `只能是 ${allowed}`,
    unknownRun: (id) => `找不到执行记录 ${id}`,
    unknownAgent: (id) => `找不到 Agent ${id}`,
    unknownInboxItem: (id) => `找不到收件箱条目 ${id}`,
    unknownTable: (id) => `找不到表格 ${id}`,
    unknownRow: (id) => `找不到记录 ${id}`,
    noReview: "该执行记录没有待审查的结果",
    mergeConflict: (files) => `合并冲突：${files.join(", ")}`,
    pathEscapes: "路径超出了项目目录",
    runInactive: "该执行已结束",
    unknownTool: (name) => `未知工具 ${name}`,
    unknownCommand: (name) => `未知命令 ${name}`,
    missingArgument: (name) => `缺少参数 ${name}`,
    sendLoopLimit: (limit) => `本次执行的 send 次数已达上限 ${limit}`,
    writeOutsideAlign: "worker 只能写 .work/ 下的文件",
    notConnected: "没有连接到 Align",
    noTaskForRun: "本次执行没有关联任务",
    unknownChange: (id) => `找不到写入记录 ${id}`,
  },
  hints: {
    unknownCommand: "用 align --help 看可用命令。",
    sendLoopLimit: "少发几条，或改用 align task wait 等对方。",
    writeOutsideAlign: "把改动写在工作区里，或请人来改这个文件。",
    notConnected: "先打开 Align 应用，或检查 ALIGN_BRIDGE_URL 与 ALIGN_TOKEN。",
    noTaskForRun: "带上任务 id：align task get <task-id>。",
  },
  files: {
    decisionsHeading: "# 决策\n",
  },
};

const en: HostText = {
  tools: {
    task_get:
      "Read the current task: title, acceptance criteria, the context files of its node chain, and the project's check commands.",
    task_progress: "Report one line of progress; it shows on the task timeline and the team board.",
    task_ask:
      "Ask the human a question. Blocks until they answer. Options are optional and the human may answer freely — their exact text comes back in answer.",
    task_done:
      "Declare completion with a summary (what changed, how it was verified, remaining risks). Do not commit yourself; changes in the working directory are collected into a candidate commit for a human to review.",
    task_note:
      "Leave a note for another task (an interface agreement, something you need from its owner); its owner sees it on their timeline.",
  },
  events: {
    skippedDocs: (paths) =>
      `Skipped registered documents that no longer exist: ${paths.join(", ")}`,
    proposalRequest: "Read the repository and propose a work tree with tasks.",
    noProposal: "No parseable proposal came back.",
    proposalTitle: "Initial work tree proposal",
    proposalBody: "Nodes and tasks proposed from the repository layout.",
    proposalInInbox: "The proposal is in the Inbox.",
    cliFailed: "The CLI exited abnormally without output.",
    emptyTurn:
      "The Agent ended without saying anything, calling a tool or changing a file; its model or account is the likely cause — see stderr.log.",
    finished: "Run finished.",
    stoppedByUser: "Stopped by the user.",
    merged: "Merged into main.",
    rejected: (reason) => `Review rejected: ${reason}`,
    rejectFollowUp: (reason) =>
      `The previous round was rejected in review. Reason: ${reason}\nRevise to address that reason.`,
    mergeConflictTitle: (branch) => `Conflict while merging ${branch}`,
    mergeConflictBody:
      "The merge was aborted; the main directory is unchanged. Let the Agent redo the work on the latest main, or resolve it by hand.",
    cannotStart: (executable, message) => `Cannot start ${executable}: ${message}`,
    error: (message) => `Error: ${message}`,
    noteFrom: (agentName, taskTitle, text) => `From ${agentName} (task ${taskTitle}): ${text}`,
    noteUndelivered: (taskId, text) => `Note for ${taskId} (no run yet on their side): ${text}`,
    askDefaultTitle: "Your decision is needed",
    askTimedOut: "No answer arrived; decide yourself or ask again later.",
    stalledTitle: "The Agent seems stuck",
    stalledBody: (minutes) => `Nothing has happened in this turn for ${minutes} minutes.`,
    stalledStop: "Stop",
    stalledWait: (minutes) => `Wait another ${minutes} minutes`,
    runTimedOut: (hours) => `The run passed its ${hours}-hour limit and was stopped.`,
    queued: (ahead) => `Queued: ${ahead} ahead`,
    undelivered: (texts) =>
      `The run ended before these follow-up messages were delivered; please send them again:\n${texts.map((t) => `- ${t}`).join("\n")}`,
    resumeFollowUp: "Continue the previous work; start with align task get to see where it stands.",
    resumeChatFollowUp: "The Host restarted and cut your reply short; please finish it.",
    notResumable: "Only a run the Host restart interrupted can be resumed",
    taskCreated: (id, title) => `Created task ${id} "${title}"`,
    taskUpdated: (id, title) => `Changed task ${id} "${title}"`,
    taskDispatched: (id, agentName) => `Dispatched task ${id} to ${agentName}`,
    areaCreated: (id, title) => `Created node ${id} "${title}"`,
    changeReverted: "That write has been undone.",
    assignTitle: (taskTitle) => `"${taskTitle}" has no owner`,
    assignBody: "Pick an Agent to take it; it is written onto the task and dispatched at once.",
    workspaceSetup: (command) => `Preparing the workspace: ${command}`,
    workspaceSetupFailed: (command, exitCode, tail) =>
      `Workspace setup command failed (exit ${exitCode}): ${command}${tail ? `\n${tail}` : ""}`,
  },
  errors: {
    workflowReadOnly:
      "This operation is not connected for this project. Work nodes, tables, and registered documents can be managed here.",
    workflowInvalid: (detail) => `Cannot read project context: ${detail}`,
    contextAssetUnavailable: (detail) => `Cannot read image: ${detail}`,
    notGitRepo: "The selected directory is not a Git repository",
    noProject: "No project is open",
    fileProjectChanged:
      "The project changed. Your draft is preserved; return to its project to save it.",
    agentBusy: (name) => `${name} is already running another task`,
    taskAlreadyRunning: "This task is already running",
    deleteChildrenFirst: "Delete or move the child nodes first",
    moveTasksFirst: "Move the tasks under this node first",
    createAreaFirst: "Create a node first",
    archived: (name) => `${name} is archived; restore it or pick another Agent`,
    noOwner: "No owner: pick an Agent",
    unknownTask: (id) => `Unknown task ${id}`,
    unknownArea: (id) => `Unknown node ${id}`,
    unsupportedHere: "This Host cannot serve that command",
    badSection: (allowed) => `Must be one of ${allowed}`,
    unknownRun: (id) => `Unknown run ${id}`,
    unknownAgent: (id) => `Unknown Agent ${id}`,
    unknownInboxItem: (id) => `Unknown inbox item ${id}`,
    unknownTable: (id) => `Unknown table ${id}`,
    unknownRow: (id) => `Unknown row ${id}`,
    noReview: "This run has nothing waiting for review",
    mergeConflict: (files) => `Merge conflict: ${files.join(", ")}`,
    pathEscapes: "The path escapes the project",
    runInactive: "This run is no longer active",
    unknownTool: (name) => `Unknown tool ${name}`,
    unknownCommand: (name) => `Unknown command ${name}`,
    missingArgument: (name) => `Missing argument ${name}`,
    sendLoopLimit: (limit) => `This run has reached its limit of ${limit} sends`,
    writeOutsideAlign: "A worker may only write files under .work/",
    notConnected: "Not connected to Align",
    noTaskForRun: "This run has no task attached",
    unknownChange: (id) => `Unknown change record ${id}`,
  },
  hints: {
    unknownCommand: "Run align --help to see the available commands.",
    sendLoopLimit: "Say what you need in fewer messages, or use align task wait.",
    writeOutsideAlign: "Write the change in your workspace, or ask a human to edit that file.",
    notConnected: "Open the Align app, or check ALIGN_BRIDGE_URL and ALIGN_TOKEN.",
    noTaskForRun: "Name the task: align task get <task-id>.",
  },
  files: {
    decisionsHeading: "# Decisions\n",
  },
};

const DICTIONARIES: Record<Language, HostText> = { zh, en };

/** The Host's own sentences in `language`. Unknown values fall back to Chinese. */
export function hostText(language: Language | string | undefined): HostText {
  return language === "en" ? DICTIONARIES.en : DICTIONARIES.zh;
}

/** Narrow a stored value to a `Language`, defaulting to Chinese. */
export function asLanguage(value: unknown): Language {
  return value === "en" ? "en" : "zh";
}
