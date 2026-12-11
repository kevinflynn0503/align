import type { Language } from "./objects.js";

/*
 * The command table of docs/product/32 §7.2, as data. One descriptor per
 * command; the `align` CLI's subcommand tree, the MCP `tools/list` and the
 * Skill's `command-guide.md` are all rendered from this list, so the three
 * cannot drift. Handlers live in the Host
 * (`real-host/src/coordination/tools/commands`).
 *
 * Descriptions are written here in both languages for the same reason the
 * rest of the Host's sentences live in `i18n.ts`: an Agent reads them in the
 * project's language.
 */

/** A sentence the Host authors about a command, in both languages. */
export interface CommandText {
  readonly zh: string;
  readonly en: string;
}

export type ParamType = "string" | "number" | "boolean" | "string[]" | "object[]";

export interface CommandParam {
  /** Key in the args object, and the flag name (`--since`) or placeholder (`<id>`). */
  readonly name: string;
  readonly kind: "positional" | "flag";
  readonly type: ParamType;
  readonly required: boolean;
  readonly describe: CommandText;
  /**
   * JSON Schema of one element of an `object[]` parameter, so the MCP client
   * sees the fields; the CLI passes the whole list as one JSON string.
   */
  readonly items?: Readonly<Record<string, unknown>>;
}

export interface CommandDescriptor {
  /** Dotted command name, e.g. `task.get`; the CLI spells it `align task get`. */
  readonly name: string;
  /** Name the same command carries as an MCP tool, e.g. `task_get`. */
  readonly mcpName: string;
  readonly describe: CommandText;
  readonly params: readonly CommandParam[];
}

const p = (
  kind: CommandParam["kind"],
  name: string,
  type: ParamType,
  required: boolean,
  zh: string,
  en: string,
): CommandParam => ({ name, kind, type, required, describe: { zh, en } });

const pos = (name: string, type: ParamType, required: boolean, zh: string, en: string) =>
  p("positional", name, type, required, zh, en);
const flag = (name: string, type: ParamType, required: boolean, zh: string, en: string) =>
  p("flag", name, type, required, zh, en);

const TIMEOUT = flag(
  "timeout",
  "number",
  false,
  "超时秒数，超时返回 timedOut，不取消对方",
  "Timeout in seconds; returns timedOut without cancelling the other side",
);
const SINCE = flag(
  "since",
  "number",
  false,
  "从任务时间线的第几条事件之后开始算",
  "Index in the task timeline to count new events from",
);

const command = (
  name: string,
  zh: string,
  en: string,
  params: readonly CommandParam[] = [],
): CommandDescriptor => ({
  name,
  mcpName: name.replaceAll(".", "_"),
  describe: { zh, en },
  params,
});

/** Every command an Agent or a person can run (32 §7.2). */
export const COMMANDS: readonly CommandDescriptor[] = [
  command(
    "task.get",
    "读取任务：标题、验收条件、节点链上下文、项目检查命令，可带时间线。",
    "Read a task: title, acceptance criteria, node-chain context, project checks, optionally its timeline.",
    [
      pos(
        "id",
        "string",
        false,
        "任务 id，省略即本 Run 的任务",
        "Task id; defaults to this Run's task",
      ),
      flag("timeline", "boolean", false, "附带任务时间线事件", "Include the task timeline events"),
      SINCE,
    ],
  ),
  command(
    "task.progress",
    "报告一句进度，进入任务时间线。",
    "Report one line of progress onto the task timeline.",
    [pos("text", "string", true, "进度内容", "The progress line")],
  ),
  command(
    "task.ask",
    "向人提问，阻塞到人回答或超时。不要把普通进度当成提问。",
    "Ask the human a question; blocks until they answer or it times out. Do not use it for ordinary progress.",
    [
      flag("question", "string", false, "要问的问题", "The question to ask"),
      flag(
        "option",
        "string[]",
        false,
        "可选答案，人也可以自由作答",
        "Suggested answers; the human may still answer freely",
      ),
      flag("body", "string", false, "补充说明", "Extra context"),
    ],
  ),
  command(
    "task.done",
    "声明完成并给出总结；改动会被收集成候选提交交给人审查。",
    "Declare completion with a summary; the changes are collected into a candidate commit for a human to review.",
    [
      flag(
        "summary",
        "string",
        true,
        "改了什么、怎么验证、还有什么风险",
        "What changed, how it was verified, what risks remain",
      ),
    ],
  ),
  command(
    "review.verdict",
    "审查者交出对候选的结论，不再借 task_done：pass 表示通过，changes_requested 表示要改。每条发现标明 blocking | major | minor；有 blocking 就必须是 changes_requested。结论进入该候选的审查页，供人决定合并或打回。",
    "A reviewer hands in the verdict on a candidate instead of calling task_done: pass, or changes_requested. Each finding is blocking | major | minor; any blocking one requires changes_requested. The verdict lands on the candidate's review page for the person to merge or send back.",
    [
      flag("verdict", "string", true, "pass | changes_requested", "pass | changes_requested"),
      flag(
        "summary",
        "string",
        true,
        "你核对了什么、运行了什么、结论依据",
        "What you checked, what you ran, and what the verdict rests on",
      ),
      {
        ...flag(
          "findings",
          "object[]",
          false,
          "发现列表：severity（blocking | major | minor）、text、path（可选）",
          "Findings: severity (blocking | major | minor), text, optional path",
        ),
        items: {
          type: "object",
          properties: {
            severity: { type: "string", enum: ["blocking", "major", "minor"] },
            text: { type: "string" },
            path: { type: "string" },
          },
          required: ["severity", "text"],
        },
      },
      flag(
        "task",
        "string",
        false,
        "被审查的任务 id，省略即本 Run 的任务",
        "The reviewed task id; defaults to this Run's task",
      ),
    ],
  ),
  command(
    "task.decision",
    "把一条值得后续记住的决定追加到所属节点的决定文件；由 Host 排队落盘，不要自己写 .work/。",
    "Append one decision worth remembering to the owning node's decisions file; the Host queues the write, so never edit .work/ directly.",
    [
      pos("text", "string", true, "决定内容", "The decision"),
      flag(
        "task",
        "string",
        false,
        "任务 id，省略即本 Run 的任务",
        "Task id; defaults to this Run's task",
      ),
    ],
  ),
  command(
    "task.send",
    "给目标任务留言并唤醒负责人（--wait 会等到对方下一个停点）。需要让所有人看到的进展、占用和交接用 board_post。",
    "Message a task and wake its owner (--wait blocks until their next stop point). Progress, claims and handoffs everyone should see go through board_post.",
    [
      pos("taskId", "string", true, "目标任务 id", "Target task id"),
      pos("text", "string", true, "留言内容", "The message"),
      flag("wait", "boolean", false, "等待对方下一个停点", "Wait for their next stop point"),
      TIMEOUT,
    ],
  ),
  command(
    "task.wait",
    "阻塞到目标任务的下一个停点，返回停点类型、新事件与最新总结。",
    "Block until the target task reaches its next stop point; returns the stop kind, the new events and the latest summary.",
    [pos("taskId", "string", true, "目标任务 id", "Target task id"), SINCE, TIMEOUT],
  ),
  command(
    "task.list",
    "列出任务，可按节点、状态、负责人过滤。",
    "List tasks, optionally filtered by node, status or assignee.",
    [
      flag("area", "string", false, "只看该节点下的任务", "Only tasks under this node"),
      flag("status", "string", false, "只看该状态的任务", "Only tasks in this status"),
      flag("assignee", "string", false, "只看该 Agent 的任务", "Only tasks assigned to this Agent"),
    ],
  ),
  command(
    "task.create",
    "在任何频道新建任务，可带验收条件、前置和负责人。建任务不等于派发。",
    "Create a task in any channel, with acceptance, prerequisites and an owner if wanted. Creating a task does not dispatch it.",
    [
      flag("title", "string", true, "任务标题", "Task title"),
      flag("goal", "string", false, "任务正文", "Task description"),
      flag("area", "string", true, "所属节点 id", "Node id it belongs to"),
      flag("acceptance", "string", false, "验收条件", "Acceptance criteria"),
      flag("parent", "string", false, "父任务 id", "Parent task id"),
      flag("assignee", "string", false, "负责人 Agent id", "Assignee Agent id"),
      flag(
        "dependsOn",
        "string[]",
        false,
        "前置任务 id；未完成的前置会阻止本任务开始。只在必须读到对方产物时才写",
        "Prerequisite task ids; an unfinished prerequisite blocks this task. Only when it must read the other's output",
      ),
    ],
  ),
  command(
    "task.update",
    "更新任意任务的状态、标题、正文、验收条件、频道、负责人和前置。done 与 review 不能由 Agent 直接设：完成走 task_done 交候选，审查与合并后由 Host 置为 done。",
    "Update any task: status, title, description, acceptance, channel, assignee and prerequisites. An agent cannot set done or review directly: completion goes through task_done, and the Host sets done after review and merge.",
    [
      pos("id", "string", true, "任务 id", "Task id"),
      flag(
        "status",
        "string",
        false,
        "任务状态：todo | running | waiting | review | done（执行者只能用前三个）",
        "Task status: todo | running | waiting | review | done (an agent cannot set review or done directly)",
      ),
      flag("title", "string", false, "新标题", "New title"),
      flag("goal", "string", false, "任务正文", "Task description"),
      flag("acceptance", "string", false, "新验收条件", "New acceptance criteria"),
      flag("area", "string", false, "新节点 id", "New node id"),
      flag("assignee", "string", false, "新负责人 Agent id", "New assignee Agent id"),
      flag(
        "dependsOn",
        "string[]",
        false,
        "整体替换前置任务 id",
        "Replace the prerequisite task ids",
      ),
    ],
  ),
  command(
    "task.dispatch",
    "派发任务给负责人或指定成员；人要求做事时用，人只是讨论或提问时不用。",
    "Dispatch a task to its owner or a named member; when the person asks for work to be done, not while they are only discussing or asking.",
    [
      pos("id", "string", true, "任务 id", "Task id"),
      flag(
        "agent",
        "string",
        false,
        "指定 Agent，省略用节点的有效负责人",
        "Agent to run it; defaults to the node's effective owner",
      ),
    ],
  ),
  command("area.list", "列出全部节点。", "List every node."),
  command(
    "area.get",
    "读取一个节点：标题、负责人、路径、说明、注册文档。",
    "Read one node: title, owner, paths, summary, registered documents.",
    [pos("id", "string", true, "节点 id", "Node id")],
  ),
  command("area.create", "新建节点（频道）。", "Create a node (channel).", [
    flag("title", "string", true, "节点标题", "Node title"),
    flag(
      "summary",
      "string",
      false,
      "一句话：这个频道管什么、不管什么",
      "One sentence: what this channel covers and what it does not",
    ),
    flag(
      "worktreeIsolation",
      "string",
      false,
      "true | false：该频道的任务是否在独立工作树里跑，默认 true；纯文档频道设 false",
      "true | false: whether this channel's tasks run in isolated worktrees, default true; false for a documents-only channel",
    ),
    flag(
      "id",
      "string",
      false,
      "节点 id，省略则由标题生成",
      "Node id; derived from the title when omitted",
    ),
    flag("parent", "string", false, "父节点 id", "Parent node id"),
    flag("owner", "string", false, "负责人 Agent id", "Owning Agent id"),
    flag(
      "paths",
      "string[]",
      false,
      "该节点负责的代码路径",
      "Code paths this node is responsible for",
    ),
  ]),
  command(
    "brief.get",
    "读取共同理解：目标 / 边界 / 当前理解 / 未决，项目级或某节点。",
    "Read the shared understanding — goal / boundaries / current / open — for the project or one node.",
    [flag("area", "string", false, "节点 id，省略即项目级", "Area id; defaults to the project")],
  ),
  command(
    "brief.update",
    "改写共同理解的一段。人每次说话后必须重写「当前理解」；人改过的段落以人的为准。",
    "Rewrite one section of the shared understanding. Rewrite `current` after every human message; a section the person edited is theirs.",
    [
      pos(
        "section",
        "string",
        true,
        "goal | boundaries | current | open",
        "goal | boundaries | current | open",
      ),
      pos("text", "string", true, "新的内容", "The new text"),
      flag("area", "string", false, "节点 id，省略即项目级", "Area id; defaults to the project"),
    ],
  ),
  command(
    "context.register",
    "把一份需要与人对齐的文档登记进上下文目录；可用 status 指定 draft 或 adopted。Host 排队写 .work/context.yaml，不要自己改。",
    "Register a document that must align with people in the context directory. Pass status draft or adopted. The Host queues the .work/context.yaml write, so never edit it directly.",
    [
      flag(
        "path",
        "string",
        true,
        "仓库内相对路径，文件必须已存在",
        "Repo-relative path; the file must exist",
      ),
      flag("title", "string", true, "标题", "Title"),
      flag(
        "kind",
        "string",
        false,
        "document | canvas | component | …，默认 document；component 须是 .ts/.tsx 源文件，会登记为可编译预览",
        "document | canvas | component | …; defaults to document. A component must be a .ts/.tsx source file; it is registered with a compiled preview",
      ),
      flag(
        "export",
        "string",
        false,
        "kind 为 component 时的具名导出，省略则用默认导出",
        "For kind component: the named export to preview; omit for the default export",
      ),
      flag(
        "owner",
        "string",
        false,
        "归属节点 id，默认本 Run 任务所在节点或项目",
        "Owning node id; defaults to this Run's node or the project",
      ),
      flag(
        "status",
        "string",
        false,
        "draft | adopted，默认 draft",
        "draft | adopted; defaults to draft",
      ),
    ],
  ),
  command(
    "context.archive",
    "归档一份上下文文档（不删除）：从目录与注入中移出，仍可查。须经人同意后再调用。",
    "Archive a context document (never deletes): it leaves the directory and injection but stays readable. Call only after the person agrees.",
    [
      flag("id", "string", false, "条目 id", "Entry id"),
      flag("path", "string", false, "或条目路径", "Or the entry's path"),
    ],
  ),
  command(
    "context.health",
    "上下文体检：缺失文件、归属节点不存在、重复路径/标题、频道已定文档超 7 份、已定文档超 30 天未核对。只读。",
    "Context health report: missing files, missing owners, duplicate paths/titles, channels over 7 adopted entries, adopted entries unverified for 30 days. Read-only.",
  ),
  command(
    "report",
    "向人汇报一条值得看的事：做到哪、做得怎么样、偏离或阻塞。进待处理，不打断人。",
    "Report something worth the person's attention — progress, quality, drift or a blocker. Lands in the attention list without interrupting them.",
    [
      pos("text", "string", true, "汇报内容，一两句", "The report, one or two sentences"),
      flag(
        "tone",
        "string",
        false,
        "progress | done | blocked | drift",
        "progress | done | blocked | drift",
      ),
      flag("task", "string", false, "相关任务 id", "Related task id"),
    ],
  ),
  command(
    "plan.propose",
    "随时可用：把一份结构提案（频道与任务）交给人审阅。提案进入待处理，由人接受后才写入工作树；你也可以直接用 area_create 和 task_create 建。提交时 Host 只检查提案自洽（id 唯一、引用存在、依赖无环、负责人未归档），不合格会列出要改的地方。提交后用一两句话告诉人你提议了什么、为什么。",
    "Hand the person a structure proposal (channels and tasks) to review, at any time. It lands in the attention list and is written to the work tree only after the person accepts it; you can equally create channels and tasks directly with area_create and task_create. The Host only checks that the proposal is consistent (unique ids, referenced ids exist, no dependency cycle, no archived owner) and returns what to change if not. Afterwards tell the person in one or two sentences what you proposed and why.",
    [
      {
        ...flag(
          "areas",
          "object[]",
          true,
          "提议的新频道，可为空数组：id（kebab-case）、title、summary（一句话：管什么、不管什么）、parentId（可选）、paths（尽量互不重叠的目录）、owner（负责智能体 id，可选）、worktreeIsolation（代码频道 true，文档频道 false）",
          "Proposed new channels, may be empty: id (kebab-case), title, summary (one sentence: what it covers and what it does not), optional parentId, paths (directories, ideally disjoint), optional owner (Agent id), worktreeIsolation (true for code, false for documents)",
        ),
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            title: { type: "string" },
            parentId: { type: ["string", "null"] },
            paths: { type: "array", items: { type: "string" } },
            summary: { type: "string" },
            owner: { type: ["string", "null"] },
            worktreeIsolation: { type: "boolean" },
          },
          required: ["id", "title"],
        },
      },
      {
        ...flag(
          "tasks",
          "object[]",
          true,
          "提议的任务：id（kebab-case）、title（写做成什么）、areaId（提议的频道或已有频道 id）、acceptance（能用命令或可观察行为核对的条目）、goal（输入、交付物、约束）、dependsOn（前置任务 id，提议内的或已有的，只在必须读到对方产物时写）、parentId（父任务 id）、assignee（负责智能体 id，缺省继承频道负责人）、source（依据：{kind: doc | todo | git | branch | conversation, ref}）",
          "Proposed tasks: id (kebab-case), title (the outcome), areaId (a proposed or existing channel id), acceptance (items a command or observable behaviour can check), goal (inputs, deliverables, constraints), dependsOn (prerequisite task ids, proposed or existing, only when it must read the other's output), parentId (parent task id), assignee (Agent id; defaults to the channel owner), source (the evidence: {kind: doc | todo | git | branch | conversation, ref})",
        ),
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            title: { type: "string" },
            areaId: { type: "string" },
            acceptance: { type: "string" },
            goal: { type: "string" },
            dependsOn: { type: "array", items: { type: "string" } },
            parentId: { type: ["string", "null"] },
            assignee: { type: ["string", "null"] },
            source: {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["doc", "todo", "git", "branch", "conversation"] },
                ref: { type: "string" },
              },
              required: ["kind", "ref"],
            },
          },
          required: ["id", "title", "areaId", "acceptance"],
        },
      },
      flag(
        "summary",
        "string",
        false,
        "一两句话：提议了什么、为什么，显示在待处理里",
        "One or two sentences on what you propose and why, shown in the attention list",
      ),
    ],
  ),
  command(
    "agent.list",
    "列出小队：总负责在前；智能体名称、CLI 可用性、负责节点、当前状态（空闲、在跑、等人处理、排队中）。",
    "List the project team, coordinator first: agent name, CLI availability, owned nodes, current state (idle, running, waiting on a person, queued).",
  ),
  command("run.stop", "停止一次执行。", "Stop a run.", [
    pos("runId", "string", true, "执行记录 id", "Run id"),
  ]),
  command("file.read", "读取仓库里的一个文件。", "Read one file from the repository.", [
    pos("path", "string", true, "仓库相对路径", "Repository-relative path"),
  ]),
  command("file.write", "写入仓库里的一个文件。", "Write one file in the repository.", [
    pos("path", "string", true, "仓库相对路径", "Repository-relative path"),
    flag("content", "string", true, "文件全文", "The full file contents"),
    flag(
      "expected",
      "string",
      false,
      "你读到的原文；不一致就拒绝写入，避免盖掉别人的改动",
      "The contents you read; the write is refused when they no longer match, so a concurrent edit is not overwritten",
    ),
  ]),
  command(
    "channel.pin",
    "在当前业务 #频道 顶栏置顶一份文档、外部网页或个人应用。",
    "Pin a document, external URL or personal app onto a channel's top bar.",
    [
      pos("channelId", "string", true, "频道 ID", "Channel id"),
      flag("kind", "string", true, "置顶类型：doc | web | app", "Pin kind: doc | web | app"),
      flag("title", "string", true, "显示标题", "Display title"),
      flag("target", "string", true, "文档相对路径、URL 或应用 ID", "Doc path, URL or app id"),
      flag("subtitle", "string", false, "可选副标题说明", "Optional subtitle"),
    ],
  ),
  command(
    "channel.unpin",
    "取消 #频道 顶栏的某条置顶项。",
    "Remove a pinned item from a channel's top bar.",
    [pos("pinId", "string", true, "置顶项 ID", "Pin id")],
  ),
  command(
    "app.inspect",
    "查询个人应用沙盒运行时插槽与 window.alignApp API 类型签名（Creator 模式专用）。",
    "Inspect personal-app sandbox slots and window.alignApp runtime API types for Creator mode.",
  ),
  command(
    "app.list",
    "列出用户的个人应用（~/.align/apps）及其在当前项目固定到的 #频道，不含源码。",
    "List the user's personal apps (~/.align/apps) and the channels each is pinned to in this project, without source.",
  ),
  command(
    "app.get",
    "读取一个个人应用的清单、源码与当前项目的固定频道；改写前先读。",
    "Read one personal app's manifest, source and pinned channels in this project; read before rewriting it.",
    [pos("appId", "string", true, "应用 id", "App id")],
  ),
  command(
    "app.save",
    "新建或更新个人应用：由 Host 写入 ~/.align/apps/<id>/ 并热更新；不要自己写该目录。",
    "Create or update a personal app: the Host writes ~/.align/apps/<id>/ and hot-reloads it; never write that directory yourself.",
    [
      flag(
        "id",
        "string",
        false,
        "应用 id（小写字母、数字、-、_），省略则新建并由标题生成",
        "App id (lowercase letters, digits, - and _); omit to create one derived from the title",
      ),
      flag("title", "string", true, "应用名称", "App title"),
      flag("subtitle", "string", false, "一句话用途说明", "One-line purpose"),
      flag(
        "sourceCode",
        "string",
        false,
        "完整的单文件 HTML（新建时必填，最大 512KB）",
        "The complete single-file HTML (required when creating, at most 512KB)",
      ),
      flag(
        "slots",
        "string[]",
        false,
        "插槽：channel-pinned-tab | channel-inspector | sidebar-personal-app | global-page",
        "Slots: channel-pinned-tab | channel-inspector | sidebar-personal-app | global-page",
      ),
      flag(
        "permissions",
        "string[]",
        false,
        "权限：read-work | write-work | storage | network，只申请用到的",
        "Permissions: read-work | write-work | storage | network; request only what the app uses",
      ),
      flag(
        "tools",
        "string",
        false,
        "声明的工具，JSON 数组 [{name, description}]；仅作说明，Agent 目前不能调用",
        "Declared tools as a JSON array [{name, description}]; descriptive only, Agents cannot call them yet",
      ),
    ],
  ),
  command(
    "app.pin",
    "把个人应用固定到当前项目的一个或多个 #频道 顶栏（在已有固定之上追加）。",
    "Pin a personal app onto one or more channels of this project (added to its existing pins).",
    [
      pos("appId", "string", true, "应用 id", "App id"),
      flag("channels", "string[]", true, "频道（节点）id", "Channel (node) ids"),
    ],
  ),
  command(
    "app.unpin",
    "从当前项目的 #频道 取消固定个人应用；省略频道即从本项目全部取消。",
    "Unpin a personal app from channels of this project; omit channels to unpin it from the whole project.",
    [
      pos("appId", "string", true, "应用 id", "App id"),
      flag("channels", "string[]", false, "频道（节点）id", "Channel (node) ids"),
    ],
  ),
  command(
    "app.remove",
    "删除一个个人应用及其固定关系与私有存储；只在人明确要求时使用。",
    "Delete a personal app with its pins and private storage; only when the person explicitly asks.",
    [pos("appId", "string", true, "应用 id", "App id")],
  ),
  command(
    "board.post",
    "向项目/频道/任务三级轻量共享黑板报发布一条结构化进展、决定、阻塞或交接摘要（默认静默记账不唤醒上级；blocker 紧急旁路）。",
    "Post a structured progress, decision, blocker or handoff summary to the tree blackboard (silent by default; blocker triggers urgent bypass).",
    [
      flag("summary", "string", true, "简短结论或动态摘要", "Concise summary line"),
      flag(
        "kind",
        "string",
        false,
        "类型：progress | decision | blocker | handoff（默认 progress）",
        "Kind: progress | decision | blocker | handoff (default progress)",
      ),
      flag(
        "scopeType",
        "string",
        false,
        "作用域层级：project | channel | task（省略自动归属当前频道/项目）",
        "Scope tier: project | channel | task (defaults to current channel or project)",
      ),
      flag("scopeId", "string", false, "作用域 id（频道 id 或任务 id）", "Scope id"),
      flag("refs", "string[]", false, "关联文件路径或任务 id", "Referenced file paths or task ids"),
    ],
  ),
  command(
    "board.read",
    "按游标增量读取项目/频道/任务黑板报动态与当前文件占用声明。",
    "Read incremental blackboard entries and active path claims by cursor.",
    [
      flag("scopeType", "string", false, "过滤层级：project | channel | task", "Filter scope tier"),
      flag("scopeId", "string", false, "过滤作用域 id", "Filter scope id"),
      flag(
        "sinceSeq",
        "number",
        false,
        "从该序号之后增量读取",
        "Read entries strictly after this seq",
      ),
      flag(
        "limit",
        "number",
        false,
        "最大返回条数（默认 30）",
        "Maximum entries to return (default 30)",
      ),
    ],
  ),
  command(
    "board.claim",
    "声明当前任务独占修改的代码路径或目录，避免并行任务误改同一写区；Run 结束自动释放。",
    "Claim exclusive code paths for the current Run to avoid parallel write collisions; auto-released when the Run ends.",
    [
      flag("paths", "string[]", true, "声明占用的代码路径或 glob", "Code paths or globs to claim"),
      flag(
        "ttlSec",
        "number",
        false,
        "占用有效期秒数（默认 1800）",
        "Lease TTL in seconds (default 1800)",
      ),
    ],
  ),
  command(
    "memory.list",
    "检索跨项目全局记忆（~/.align/memories.yaml），可按频道标签或关键词过滤。",
    "List cross-project memories (~/.align/memories.yaml), optionally filtered by channel tag or query.",
    [
      flag("channel", "string", false, "按频道 id 或标签过滤", "Filter by channel id or tag"),
      flag("query", "string", false, "关键词过滤", "Keyword search"),
    ],
  ),
  command(
    "memory.save",
    "将提炼出的项目约定、架构偏好或排坑经验沉淀到全局记忆库（~/.align/memories.yaml）。",
    "Save a distilled convention, preference or troubleshooting lesson into global memories (~/.align/memories.yaml).",
    [
      flag("title", "string", true, "记忆标题", "Memory title"),
      flag("content", "string", true, "记忆正文内容", "Memory body"),
      flag("tags", "string[]", false, "频道或主题标签", "Channel or topic tags"),
    ],
  ),
  command(
    "note.list",
    "列出项目笔记（手写画布不在其中）：id、标题、更新时间。可按关键词过滤标题。",
    "List the project's notes (hand-drawn canvases are not included): id, title and update time. Optionally filter by a title keyword.",
    [flag("query", "string", false, "标题关键词", "Title keyword")],
  ),
  command("note.read", "读取一篇笔记的 Markdown 正文。", "Read one note's Markdown body.", [
    pos("id", "string", true, "笔记 id（来自 note_list）", "Note id (from note_list)"),
  ]),
  command(
    "note.write",
    "新建或改写一篇笔记。给 id 就是改写（可带 expected 防止覆盖别人刚改的内容），不给 id 就是新建；标题取正文第一行的标题，传 title 会写成一级标题。",
    "Create or rewrite a note. With an id it rewrites that note (pass expected so a concurrent edit is not overwritten); without one it creates a note. The title is the body's first heading; passing title writes it as the first heading.",
    [
      flag(
        "id",
        "string",
        false,
        "要改写的笔记 id；省略即新建",
        "Note to rewrite; omit to create one",
      ),
      flag("content", "string", true, "笔记的完整 Markdown 正文", "The note's full Markdown body"),
      flag(
        "title",
        "string",
        false,
        "标题（写成正文开头的一级标题）",
        "Title (written as the body's first heading)",
      ),
      flag(
        "expected",
        "string",
        false,
        "改写时：你读到的旧正文，Host 会核对",
        "When rewriting: the body you read; the Host checks it is still current",
      ),
    ],
  ),
  command(
    "doctor",
    "连接状态、token 身份、可用命令族与桥接地址。",
    "Connection status, token identity, available command families and the bridge URL.",
  ),
];

const BY_NAME = new Map(COMMANDS.map((c) => [c.name, c]));
const BY_MCP_NAME = new Map(COMMANDS.map((c) => [c.mcpName, c]));

export function commandByName(name: string): CommandDescriptor | undefined {
  return BY_NAME.get(name);
}

export function commandByMcpName(mcpName: string): CommandDescriptor | undefined {
  return BY_MCP_NAME.get(mcpName);
}

/** Command families (`task`, `area`, …) in table order. */
export function commandFamilies(): readonly string[] {
  const families: string[] = [];
  for (const c of COMMANDS) {
    const family = c.name.includes(".") ? c.name.slice(0, c.name.indexOf(".")) : c.name;
    if (!families.includes(family)) families.push(family);
  }
  return families;
}

const JSON_TYPES: Record<ParamType, Record<string, unknown>> = {
  string: { type: "string" },
  number: { type: "number" },
  boolean: { type: "boolean" },
  "string[]": { type: "array", items: { type: "string" } },
  "object[]": { type: "array", items: { type: "object" } },
};

/** The JSON Schema an MCP client sees for this command's arguments. */
export function commandSchema(
  descriptor: CommandDescriptor,
  language: Language = "en",
): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const param of descriptor.params) {
    properties[param.name] = {
      ...JSON_TYPES[param.type],
      ...(param.items ? { items: param.items } : {}),
      description: param.describe[language],
    };
    if (param.required) required.push(param.name);
  }
  return required.length
    ? { type: "object", properties, required }
    : { type: "object", properties };
}

/** `dependsOn` → `depends-on`: the spelling of a multi-word flag on the command line. */
export function flagSpelling(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

/** `align task get [<id>] [--timeline] [--since <since>]` — one usage line. */
export function commandUsage(descriptor: CommandDescriptor): string {
  const parts = ["align", ...descriptor.name.split(".")];
  for (const param of descriptor.params) {
    const body =
      param.kind === "positional"
        ? `<${param.name}>`
        : param.type === "boolean"
          ? `--${flagSpelling(param.name)}`
          : param.type === "object[]"
            ? `--${flagSpelling(param.name)} <json>`
            : `--${flagSpelling(param.name)} <${param.name}${param.type === "string[]" ? "..." : ""}>`;
    parts.push(param.required ? body : `[${body}]`);
  }
  return parts.join(" ");
}
