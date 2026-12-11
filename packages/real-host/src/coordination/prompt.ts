import type {
  Agent,
  Area,
  Language,
  PlanningConfig,
  Project,
  RuntimeStatus,
  Task,
} from "@align/contracts";
import { resolvePlanning } from "@align/contracts";

import type { NodeFact } from "./engine/input.js";
import type { AgentLoad, RosterMember } from "./roster.js";

/** One node of the chain as the prompt lists it: title, goal, and the definition's labels. */
export type NodeLine = NodeFact;

/**
 * Every Host-authored sentence of the three prompts, per language. The
 * templates below are written once and read from `L[language]`; user-authored
 * text (titles, instructions, acceptance, documents) is pasted in as is.
 */
interface PromptText {
  readonly role: string;
  readonly task: string;
  readonly area: string;
  readonly noArea: string;
  readonly acceptance: string;
  readonly context: string;
  readonly scope: string;
  readonly scopeLead: string;
  readonly finish: string;
  runChecks(checks: readonly string[]): string;
  readonly noCommit: string;
  readonly alignCli: string;
  readonly closing: string;
  readonly decisions: string;
  readonly followUp: string;
  /** Heading of the node chain section (root → leaf) and how one node reads. */
  readonly nodes: string;
  nodeLine(node: NodeLine): string;
  taskLine(type: string | undefined, state: string | undefined): string;
  /** The extra role paragraph a coordinator's Run gets in section ① (32 §8.2). */
  readonly coordinator: string;
  /** The lead's live roster (extensions-collaboration.md §6.2): heading, rules, one line per member. */
  readonly roster: string;
  rosterLine(member: RosterMember): string;
  proposalIntro(projectName: string): string;
  proposalShape(planning: PlanningConfig): string;
  /** The repository holds next to nothing: start from what the person wants. */
  readonly proposalFresh: string;
  proposalBrief(brief: string): string;
  /** Heading of the inherited-history digest the Host collected (read only). */
  readonly inherited: string;
  /** How the proposal goes back: through `plan.propose`, then a plain reply. */
  readonly proposalSubmit: string;
}

const ZH_AVAILABILITY: Record<RuntimeStatus, string> = {
  ready: "可用",
  missing: "未安装",
  unauthenticated: "未登录",
  outdated: "版本过低",
  error: "探测出错",
  unprobed: "未检测",
};
const EN_AVAILABILITY: Record<RuntimeStatus, string> = {
  ready: "available",
  missing: "not installed",
  unauthenticated: "logged out",
  outdated: "outdated",
  error: "probe error",
  unprobed: "not checked",
};
const ZH_LOAD: Record<AgentLoad, string> = {
  idle: "空闲",
  running: "在跑",
  waiting_human: "等人处理",
  queued: "排队中",
};
const EN_LOAD: Record<AgentLoad, string> = {
  idle: "idle",
  running: "running",
  waiting_human: "waiting on a person",
  queued: "queued",
};

const L: Record<Language, PromptText> = {
  zh: {
    role: "# 你的角色",
    task: "# 任务",
    area: "所属节点：",
    noArea: "（无）",
    acceptance: "验收条件：",
    context: "# 节点上下文与注册文档（从根到叶，越靠后越具体）",
    scope: "# 允许改动的范围",
    scopeLead: "优先只改这些路径：",
    finish: "# 完成标准",
    runChecks: (checks) => `完成前运行：${checks.map((c) => `\`${c}\``).join("、")}，全部通过。`,
    noCommit: "不要自行提交或推送；工作目录里的改动会被自动收集成候选提交交给人审查。",
    alignCli:
      '你拥有内置 `align` MCP 工具与同名 CLI 命令。请始终优先直接调用 `align` MCP 工具（沙盒终端会拦截本机端口），仅在没有 MCP 工具时再用终端执行 `align` CLI：阶段性进展用 `task_progress`（`align task progress "…"`）；\n' +
      '需要人决定时用 `task_ask`（`align task ask --question "…"`，会等人回答）；完成时用 `task_done`（`align task done --summary "…"`）；\n' +
      "与其它任务或总负责共享进展、占用路径、交接或上报阻塞，用黑板 `board_read` / `board_claim` / `board_post`（`align board post --json`）；需要时也可以直接 `task_create`、`task_dispatch`、`task_send`、`area_create`、`plan_propose`。\n" +
      "任务过大、缺前置或要越出频道路径时，把它说清楚（拆成任务，或用 `task_ask` / `board_post` 告诉人）。具体做法见技能 `align-core` 与你角色对应的技能。",
    closing: "结束时用一段话说明改了什么、怎么验证的、还有什么风险。",
    decisions:
      '值得后续记住的决定用 `task_decision`（`align task decision "…"`）记下来（Host 会把它追加到所属节点的决定文件），并在 `task_done` 摘要里提及；' +
      "不要自己写 .work/ 下的项目文件——那些记录由 Host 维护，直接写的改动会被候选提交挡下。",
    followUp: "# 追加说明",
    nodes: "# 所属节点链（从根到叶）",
    nodeLine: ({ title, summary, type, state }) =>
      `- ${type ? `${type} ` : ""}「${title}」${state ? `（${state}）` : ""}${summary.trim() ? `：${summary.trim()}` : ""}`,
    taskLine: (type, state) => `- 本任务：${[type, state].filter(Boolean).join(" · ")}`,
    coordinator:
      "## 前台（监工）\n" +
      "你是这个项目的前台，人只和你说话。请优先直接调用内置 `align` MCP 工具（不要在沙盒终端里跑 `align` CLI，以免回环网络被沙盒拒绝）。拆解、提案、派发与监督的完整方法在技能 `align-coordinator`，开始前先读它。要点：\n" +
      '1. **对齐**：人每说一句，先调用 `brief_update`（section=`current`，等效 CLI `align brief update current "…"`）重写「当前理解」；人改过的段落以人的为准。\n' +
      "2. **组织与派活**：你带着一支小队（见「小队」花名册）。按方法把目标拆成频道与任务（`area_create`、`task_create`，等效 CLI `align area create`、`align task create --assignee <成员 id>`，不要手改 nodes.yaml），每个任务写可核对的验收；负责人从花名册里选，节点有负责人就用节点的。" +
      "人要求做事，就是派发的要求：建好任务后调用 `task_dispatch`（等效 CLI `align task dispatch`），互不依赖的任务分给不同成员并行；人只是在讨论、提问或还没说清时不派。\n" +
      "3. **监督**：以【监督】开头的系统消息是子任务到了停点或长时间没动作。读它的摘要与改动，对照验收判断；" +
      "值得人知道的（做完、卡住、偏离）调用 `report`（tone=`done|blocked|drift`，等效 CLI `align report`），进待处理，不打扰人；普通进展不汇报。需要纠正就调用 `task_send`（`align task send`）。\n" +
      "4. **不编造**：没有依据不说完成；不确定就问（调用 `task_ask`）。以【对齐】开头的消息是人改了共同理解：据此重写「当前理解」，并纠正正在跑的工作。",
    roster:
      "## 小队\n" +
      "下面是这支小队的实时花名册，每一轮重新生成。派活优先派给「可用」且空闲或仍有并发空槽（在跑数 < 并发上限）的成员：并发槽已满的成员（在跑、等人处理、排队中）要换人或等它空出槽位；" +
      "不可用的（未安装、未登录、版本过低、探测出错）不派，告诉人要先处理什么。中途要刷新请调用 MCP 工具 `agent_list`（CLI：`align agent list`）。",
    rosterLine: (m) => {
      const slots =
        m.maxConcurrent > 1
          ? `（${m.activeRuns}/${m.maxConcurrent}${m.availableSlots > 0 ? "，可继续派发" : "，已满"}）`
          : "";
      return (
        `- ${m.lead ? "你（总负责）" : m.name}（${m.id}）· ${m.cli} · ${ZH_AVAILABILITY[m.availability]} · ${ZH_LOAD[m.load]}${slots}` +
        (m.owns.length ? ` · 负责：${m.owns.join("、")}` : "") +
        (m.brief ? ` · ${m.brief}` : "")
      );
    },
    proposalIntro: (name) =>
      `你在仓库「${name}」的根目录。请按顺序阅读：目录结构、README 与 docs、包清单与构建配置、已有方案文档、已登记的上下文，需要时再看提交记录与 TODO，`,
    proposalShape: (p) =>
      "为这个项目提出一棵**工作树**（频道）和第一批**任务**。频道是长期存在的责任边界（模块 / 功能区），\n" +
      "任务是一个负责人、一次 Run 能做完、别人能核对的具体工作。下面是这个项目的规划偏好，当作参考，不是硬性限制：\n" +
      `- 频道数量的偏好大约 ${p.areas.min}–${p.areas.max} 个（已有频道的项目可以更少），沿代码已有的目录分层划分，嵌套大约不超过 ${p.areas.maxDepth} 层；\`paths\` 尽量互不相交且真实存在，纯文档频道的 \`worktreeIsolation\` 写 false；每个频道 \`summary\` 一句话写清管什么、不管什么，\`owner\` 写花名册里的成员 id（不确定就不写）。\n` +
      `- 每个频道大约 ${Math.max(1, p.tasksPerArea.initial - 1)}–${p.tasksPerArea.initial + 1} 个任务（目标 ${p.tasksPerArea.initial}），最好有一个能立刻开始；整个提案大约 ${p.tasks.maxTotal} 个任务以内。已有大量代码或方案文档的仓库不要只给一个任务。\n` +
      `- 任务按用户可见的行为切，不按技术层切；\`title\` 写「做成什么」，单个任务最好不超过 ${p.tasks.maxHours} 小时；\`goal\` 写输入、交付物、约束；\`acceptance\` 写能用命令或可观察行为核对的条目，不写「完成」「实现」。\n` +
      `- 先后顺序真实存在就写 \`dependsOn\`（任务 id，可指向提议内的或已有的任务）：后一件要用前一件的产物，或必须在它之后才能验证——先打通主链路，再补齐，再加固。频道内和跨频道的这类先后都要连上，真正互不相干、能并行的才不连线；同批任务尽量不写同一路径。${p.splitDepth >= 2 ? "可以用 `parentId` 拆出子任务。" : "首批尽量不拆子任务。"}\n` +
      "- 来自方案、TODO、提交、分支或历史对话的任务，在 `source` 里写 `{kind: doc | todo | git | branch | conversation, ref}`；没有依据的不凑数。完整方法见技能 `align-coordinator` 的 `references/decompose.md`。",
    proposalFresh:
      "\n这个仓库几乎是空的，没有多少代码可读：就用户的目标先搭骨架——大约 2–3 个频道，每个频道 1–2 个任务，其中包括「把方案落成文档」之类的第一步，不要凭空设想一大套。\n",
    proposalBrief: (brief) =>
      `\n用户的目标与补充（它是约束也是排序依据：围绕它提议；脚手架之类已经存在的部分不要重做，更不要把整件事压成一个任务）：\n${brief}`,
    inherited: "# 已有材料摘要（Align 只读收集，已去掉疑似密钥；只当线索，不当事实，动笔前先核对）",
    proposalSubmit:
      "读完后调用 MCP 工具 `plan_propose`（CLI：`align plan propose`）把提案交给人审阅：" +
      "`areas` 是频道列表（id 用 kebab-case，title，summary，可选 parentId、paths、owner、worktreeIsolation），" +
      "`tasks` 是任务列表（id，title，areaId 指向提议的或已有的频道，acceptance，可选 goal、dependsOn、parentId、assignee、source），" +
      "`summary` 用一两句话说明提议了什么、为什么。Host 只检查提案本身是否自洽（id 唯一、引用存在、依赖无环、负责人未归档）；报错会列出要改的地方，按提示改好再调用。\n" +
      "提案会进入待处理，人接受后才写入工作树。提交成功后，用一两句平实的话告诉人你提议了什么、为什么；回复里不要出现 JSON 或代码块。",
  },
  en: {
    role: "# Your role",
    task: "# Task",
    area: "Node: ",
    noArea: "(none)",
    acceptance: "Acceptance criteria:",
    context:
      "# Node context and registered documents (root to leaf; later entries are more specific)",
    scope: "# Scope of changes",
    scopeLead: "Prefer to change only these paths:",
    finish: "# How to finish",
    runChecks: (checks) =>
      `Before finishing, run ${checks.map((c) => `\`${c}\``).join(", ")}; all must pass.`,
    noCommit:
      "Do not commit or push yourself; changes in the working directory are collected into a candidate commit for a human to review.",
    alignCli:
      'You have built-in `align` MCP tools and the `align` CLI on your PATH. Always prefer calling the `align` MCP tools directly (sandboxed shells block localhost ports), and only fall back to the shell CLI when MCP tools are unavailable: report milestones with `task_progress` (`align task progress "…"`);\n' +
      'when a human must decide, use `task_ask` (`align task ask --question "…"`, which waits for the answer); finish with `task_done` (`align task done --summary "…"`);\n' +
      "to share progress, claim paths, hand off work or report blockers, use the blackboard `board_read` / `board_claim` / `board_post` (`align board post --json`); when it helps you can also call `task_create`, `task_dispatch`, `task_send`, `area_create` and `plan_propose` directly.\n" +
      "When the task is too large, needs a prerequisite, or would leave the channel's paths, say so plainly (split it into tasks, or tell the person with `task_ask` / `board_post`). The full procedures are in the `align-core` skill and the skill for your role.",
    closing:
      "End with one paragraph on what you changed, how you verified it and what risks remain.",
    decisions:
      'Record decisions worth remembering with `task_decision` (`align task decision "…"`; the Host appends them to the owning node\'s decisions file) and mention them in `task_done`; ' +
      "do not write the project files under .work/ yourself — the Host maintains those records and a direct edit is refused by the candidate commit.",
    followUp: "# Follow-up",
    nodes: "# Node chain (root to leaf)",
    nodeLine: ({ title, summary, type, state }) =>
      `- ${type ? `${type} ` : ""}"${title}"${state ? ` (${state})` : ""}${summary.trim() ? `: ${summary.trim()}` : ""}`,
    taskLine: (type, state) => `- This task: ${[type, state].filter(Boolean).join(" · ")}`,
    coordinator:
      "## Front desk (supervisor)\n" +
      "You are this project's front desk; the person talks only to you. Always prefer calling the built-in `align` MCP tools directly instead of running `align` in a shell (sandboxed shells block loopback networking). The full method for decomposing, proposing, dispatching and supervising is in the `align-coordinator` skill; read it before you start. In short:\n" +
      '1. **Align**: after every human message, rewrite the shared understanding\'s `current` section with `brief_update` (`section="current"`, CLI equivalent `align brief update current "…"`). A section the person edited is theirs.\n' +
      "2. **Organise and dispatch**: you lead a team (see the Team roster). Break the goal into channels and tasks by the method (`area_create`, `task_create`, CLI `align area create`, `align task create --assignee <member id>`; never edit nodes.yaml by hand), each task with checkable acceptance; pick owners from the roster, and a node's owner when it has one. " +
      "A request to get something done is the request to dispatch: after creating the tasks, call `task_dispatch` (CLI `align task dispatch`), giving independent tasks to different members so they run in parallel; do not dispatch while the person is only discussing, asking, or has not said what they want yet.\n" +
      "3. **Supervise**: a system message starting with [supervision] means a child task reached a stop point or went silent. Read its summary and changes and judge against the acceptance; " +
      'when the person should know (done, blocked, drifting) call `report` (`tone="done|blocked|drift"`, CLI `align report`) — it lands in the attention list without interrupting them; ordinary progress is not reported. Correct a child with `task_send` (`align task send`).\n' +
      "4. **Never invent**: no completion without evidence; when unsure, ask (`task_ask`). A message starting with [alignment] means the person rewrote the shared understanding: rewrite `current` to match and correct running work.",
    roster:
      "## Team\n" +
      "This is your team's live roster, regenerated every turn. Dispatch to members that are available and either idle or have free concurrency slots (active runs < maxConcurrent): when a member's slots are full (running, waiting on a person, queued), pick someone else or wait for a slot; " +
      "do not dispatch to an unavailable one (not installed, logged out, outdated, probe error) and tell the person what to fix. Refresh mid-turn with the `agent_list` MCP tool (CLI: `align agent list`).",
    rosterLine: (m) => {
      const slots =
        m.maxConcurrent > 1
          ? ` (${m.activeRuns}/${m.maxConcurrent}${m.availableSlots > 0 ? `, ${m.availableSlots} free` : ", full"})`
          : "";
      return (
        `- ${m.lead ? "you (coordinator)" : m.name} (${m.id}) · ${m.cli} · ${EN_AVAILABILITY[m.availability]} · ${EN_LOAD[m.load]}${slots}` +
        (m.owns.length ? ` · owns: ${m.owns.join(", ")}` : "") +
        (m.brief ? ` · ${m.brief}` : "")
      );
    },
    proposalIntro: (name) =>
      `You are at the root of the repository "${name}". Read in this order: the directory layout, the README and docs, package manifests and build config, any existing plan documents, the registered context, and, when needed, the commit log and TODOs,`,
    proposalShape: (p) =>
      "and propose a **work tree** (channels) and a first batch of **tasks** for this project. Channels are long-lived boundaries of responsibility (modules / feature areas);\n" +
      "a task has one owner, fits in one Run, and can be checked by someone else. These are this project's planning preferences: guidance, not hard limits:\n" +
      `- about ${p.areas.min}–${p.areas.max} channels (fewer when the project already has some), split along the code's existing layers and nested roughly no deeper than ${p.areas.maxDepth}; \`paths\` ideally disjoint and really existing; \`worktreeIsolation\` false for a documents-only channel; a one-sentence \`summary\` saying what it covers and what it does not; \`owner\` an Agent id from the team roster (leave it out when unsure).\n` +
      `- about ${Math.max(1, p.tasksPerArea.initial - 1)}–${p.tasksPerArea.initial + 1} tasks per channel (aim for ${p.tasksPerArea.initial}), ideally one that can start now; roughly ${p.tasks.maxTotal} tasks in all or fewer. Do not propose a single task for a repository with a lot of code or plan documents.\n` +
      `- Cut tasks by user-visible behaviour, not by technical layer; write \`title\` as the outcome, sized for about ${p.tasks.maxHours} hours at most; \`goal\` holds inputs, deliverables and constraints; \`acceptance\` lists items checkable by a command or an observable behaviour, never just "done" or "implemented".\n` +
      `- Write \`dependsOn\` (task ids, proposed or existing) wherever an order really exists: a task uses another's output, or can only be verified after it — get the main path working first, then fill in, then harden. Connect such orderings within a channel and across channels, leave unconnected only tasks that are truly independent and can run in parallel; avoid two tasks in a batch writing the same path. ${p.splitDepth >= 2 ? "You may use `parentId` for subtasks." : "Prefer not to split into subtasks in a first batch."}\n` +
      "- For tasks taken from plans, TODOs, commits, branches or past conversations, give `source` as `{kind: doc | todo | git | branch | conversation, ref}`; do not pad. The full method is in the `align-coordinator` skill, `references/decompose.md`.",
    proposalFresh:
      "\nThis repository holds next to nothing to read: build a skeleton from the person's goal — about 2–3 channels with 1–2 tasks each, including first steps such as turning the plan into a document; do not invent a large structure.\n",
    proposalBrief: (brief) =>
      `\nThe person's goal and notes (a constraint and the order of priority: propose around it; do not redo what already exists, such as scaffolding, and never squeeze the whole thing into one task):\n${brief}`,
    inherited:
      "# Digest of existing material (collected read-only by Align, suspected secrets removed; treat as leads, not facts, and verify before you rely on it)",
    proposalSubmit:
      "When you have read enough, hand the proposal to the person with the `plan_propose` MCP tool (CLI: `align plan propose`): " +
      "`areas` is the list of channels (kebab-case id, title, summary, optional parentId, paths, owner, worktreeIsolation), " +
      "`tasks` is the list of tasks (id, title, areaId naming a proposed or existing channel, acceptance, optional goal, dependsOn, parentId, assignee, source), " +
      "and `summary` says in one or two sentences what you propose and why. The Host only checks that the proposal is consistent (unique ids, referenced ids exist, no dependency cycle, no archived owner); an error lists what to change, so fix it and call again.\n" +
      "The proposal waits in the attention list and is written to the work tree only after the person accepts it. Once it is submitted, tell the person in one or two plain sentences what you proposed and why; never put JSON or code blocks in your reply.",
  },
};

/**
 * What an agent gets when a Task is dispatched (docs/product/29 §2.2):
 * agent instructions, the Task, then area context root-first so the leaf
 * speaks last, then the project's check commands. Nothing else. Written in
 * `project.language`.
 *
 * `context` is the node's own files followed by the documents registered onto
 * the nodes (`contextFilesFor`); a registered path that no longer holds any
 * text is dropped here rather than shown as an empty section.
 */
export function dispatchPrompt(input: {
  project: Project;
  task: Task;
  agent: Agent;
  areaChain: readonly Area[];
  context: readonly { path: string; content: string }[];
  /** The chain with each node's goal and labels (coordination.md §2); omitted for the bare path only. */
  nodes?: readonly NodeLine[] | undefined;
  /** The task's own type and state labels from the project definition. */
  taskLabels?: { readonly type?: string; readonly state?: string } | undefined;
  followUp?: string | undefined;
  /** The role section is delivered separately (32 §6.2: `--append-system-prompt`). */
  omitRole?: boolean | undefined;
}): string {
  const { project, task, agent, areaChain, context, followUp } = input;
  const t = L[project.language];
  const areaPath = areaChain.map((a) => a.title).join(" / ");
  const parts: string[] = [];
  const role = input.omitRole ? "" : rolePrompt(agent, project.language);
  if (role) parts.push(role);
  parts.push(
    [
      t.task,
      `**${task.title}**`,
      `${t.area}${areaPath || t.noArea}`,
      task.goal?.trim() ? `\n${task.goal.trim()}` : "",
      task.acceptance.trim() ? `\n${t.acceptance}\n${task.acceptance.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
  const chain = nodeChainBlock(project.language, input.nodes ?? [], input.taskLabels);
  if (chain) parts.push(chain);
  const readable = context.filter((c) => c.content.trim());
  if (readable.length) {
    parts.push(
      `${t.context}\n` + readable.map((c) => `## ${c.path}\n${c.content.trim()}`).join("\n\n"),
    );
  }
  const scoped = areaChain.flatMap((a) => a.paths);
  if (scoped.length)
    parts.push(`${t.scope}\n${t.scopeLead}\n${scoped.map((p) => `- ${p}`).join("\n")}`);
  parts.push(
    [
      t.finish,
      project.checks.length ? t.runChecks(project.checks) : "",
      t.noCommit,
      t.alignCli,
      t.closing,
      t.decisions,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  if (followUp) parts.push(`${t.followUp}\n${followUp.trim()}`);
  return parts.join("\n\n");
}

/**
 * The node chain section of coordination.md §2: every node from the root to
 * the task's own, with its goal and the definition's labels, then the task's
 * labels. Empty when there is nothing to say.
 */
export function nodeChainBlock(
  language: Language,
  nodes: readonly NodeLine[],
  taskLabels?: { readonly type?: string; readonly state?: string } | undefined,
): string {
  const t = L[language];
  const labelled = Boolean(taskLabels?.type || taskLabels?.state);
  if (!nodes.length && !labelled) return "";
  return [
    t.nodes,
    ...nodes.map((node) => t.nodeLine(node)),
    labelled ? t.taskLine(taskLabels!.type, taskLabels!.state) : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Where a task's Run appends the decisions worth keeping: next to the node it belongs to. */
export function decisionsPathFor(task: Pick<Task, "areaId">): string {
  return `.work/decisions/${task.areaId || "project"}.md`;
}

export function proposalPrompt(
  project: Project,
  brief: string,
  planning: PlanningConfig = resolvePlanning(project),
  inherited = "",
  fresh = false,
): string {
  const t = L[project.language];
  return [
    t.proposalIntro(project.name),
    fresh ? t.proposalFresh : "",
    t.proposalShape(planning),
    brief.trim() ? t.proposalBrief(brief.trim()) : "",
    inherited.trim() ? `\n${t.inherited}\n${inherited.trim()}` : "",
    ``,
    t.proposalSubmit,
  ].join("\n");
}

// Behavior adapted from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7,
// server/internal/service/builtin_skills/multica-onboarding/SKILL.md.
// Align keeps its own read-only proposal/accept/dispatch boundary. Attribution: third_party/multica.
/** Onboarding proposes one inspectable outcome; normal board planning keeps its own prompt. */
export function onboardingFirstWorkPrompt(
  project: Project,
  brief: string,
  owners: readonly { id: string; title: string }[],
): string {
  const zh = project.language === "zh";
  return [
    zh
      ? `为「${project.name}」提出第一件小而完整的工作。读必要的仓库和资料；先提议，由用户审阅，不要在这一步直接创建工作或设置定时任务。`
      : `Propose one small, complete first work item for "${project.name}". Read the necessary repository context. Propose first for the user to review; do not create work or schedule anything at this step.`,
    zh
      ? "将用户目标收敛到一个可检查的结果。只提议一个 Task，说明需要的输入、交付物、约束和验收标准。即使目标很大，也先选一件有用且独立的工作；不要生成项目路线图。"
      : "Reduce the goal to one inspectable outcome. Propose exactly one Task with inputs, deliverables, constraints and acceptance criteria. For a larger goal choose one useful independent starting point, not a project roadmap.",
    zh
      ? "优先复用下列真实归属 ID，并保持 areas 为空。只有没有合适归属时才提议最多一个新节点，不重写现有节点；task.areaId 必须属于此列表或该新节点。"
      : "Reuse an existing owner ID below and leave areas empty. Only if no owner fits, propose at most one new area without overwriting an existing one. task.areaId must name a listed owner or that new area.",
    JSON.stringify(owners.map(({ id, title }) => ({ id, title }))),
    zh ? `用户目标：\n${brief.trim()}` : `User goal:\n${brief.trim()}`,
    zh
      ? "调用 MCP 工具 `plan_propose`（CLI：`align plan propose`）提交：`areas` 为空数组，`tasks` 只含一个任务（id 如 first-work，title，areaId 为上面的真实归属 ID，acceptance 写输入、产物、约束与完成标准），`summary` 一两句话说明为什么先做这件事。工具报错就按提示改好再调用。用户会先审阅并接受，然后另行决定是否开始执行。\n提交成功后，用一两句平实的话告诉用户你提议先做什么、为什么；回复里不要出现 JSON 或代码块。"
      : "Submit it with the `plan_propose` MCP tool (CLI: `align plan propose`): `areas` empty, `tasks` holding exactly one task (an id such as first-work, title, areaId naming an owner ID above, acceptance covering inputs, deliverables, constraints and completion criteria), and `summary` saying in one or two sentences why this comes first. If the tool returns an error, fix it and call again. The user reviews and accepts it before separately choosing to start execution.\nOnce it is submitted, tell the user in one or two plain sentences what you propose to do first and why; never put JSON or code blocks in your reply.",
  ].join("\n\n");
}

/**
 * Sections ① and ② of the layered system prompt (32 §6.2): who this Agent is.
 * A runtime with a system-prompt channel takes it there (`claude` puts it in
 * `--append-system-prompt`); a one-shot CLI gets it at the top of the prompt.
 */
export function rolePrompt(agent: Pick<Agent, "instructions">, language: Language): string {
  const instructions = agent.instructions.trim();
  return instructions ? `${L[language].role}\n${instructions}` : "";
}

/** The coordinator paragraph of 32 §8.2, appended to section ① for `project.coordinatorId`'s Runs. */
export function coordinatorPrompt(language: Language): string {
  return L[language].coordinator;
}

/** The lead's live roster section; empty when there is nobody to list. */
export function rosterPrompt(members: readonly RosterMember[], language: Language): string {
  if (!members.length) return "";
  const t = L[language];
  return [t.roster, ...members.map((m) => t.rosterLine(m))].join("\n");
}

export function chatPrompt(
  agent: Agent,
  text: string,
  language: Language,
  omitRole = false,
): string {
  const role = omitRole ? "" : rolePrompt(agent, language);
  return [role ? `${role}\n` : "", text.trim()].filter(Boolean).join("\n");
}
