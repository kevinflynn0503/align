import type { Language, TreeProposal } from "@align/contracts";

/*
 * What the mock's scripted agents say, per language. Everything the Host
 * itself authors (errors, status summaries, skipped-document notes) comes from
 * `hostText` in @align/contracts; only the fake agent's lines live here.
 */
export interface ScriptedText {
  start(taskTitle: string): string;
  readonly understood: string;
  questionTitle(agentName: string): string;
  readonly questionBody: string;
  readonly questionOptions: readonly string[];
  done(taskTitle: string, files: number): string;
  reply(humanText: string): string;
  chatReply(humanText: string): string;
  /** The front desk rewriting 当前理解 after the person edited another section. */
  realigned(humanText: string): string;
  /** A supervisor report after a child task finished. */
  reportDone(taskTitle: string, files: number): string;
  firstWork(ownerId: string, taskId: string, brief: string, needsOwner: boolean): TreeProposal;
  proposal(ownerId: string, taskIds: readonly [string, string]): TreeProposal;
  /** The plain reply after `plan_propose` landed: what was proposed, never the JSON. */
  proposalReply(areas: number, tasks: number): string;
}

const zh: ScriptedText = {
  start: (title) => `开始处理「${title}」。先读节点上下文。`,
  understood: "已理解验收条件，开始改动。",
  questionTitle: (name) => `${name} 想确认测试用的 CAPTCHA_SECRET 放在哪里`,
  questionBody: "测试需要 CAPTCHA_SECRET。写进本地 .env，还是改用测试环境的内存配置？",
  questionOptions: ["写进本地 .env", "用内存配置"],
  done: (title, files) => `已完成「${title}」：${files} 个文件改动，typecheck 与 test 通过。`,
  reply: (text) => `收到：「${text}」。我会据此调整。`,
  chatReply: (text) =>
    `收到：「${text}」。我看了相关节点的 README 与 decisions，建议先拆成 2–3 个可验证的任务，再逐个派发。`,
  realigned: (text) =>
    `按你改的「${text.slice(0, 30)}」重新对齐：先做这一件，其余暂停；正在跑的任务已收到纠正。`,
  reportDone: (title, files) => `「${title}」做完了：${files} 个文件改动，检查通过，等你审查。`,
  proposalReply: (areas, tasks) =>
    areas
      ? `我读了仓库，提议建 ${areas} 个频道、先做 ${tasks} 件任务，按代码的模块边界划分。提案在待处理里，你确认后才会写入。`
      : `我提议先做 ${tasks} 件小而完整的工作，挂在现有的项目节点下，做完就能检查结果。提案在待处理里，你确认后才会写入。`,
  firstWork: (ownerId, taskId, brief, needsOwner) => ({
    areas: needsOwner
      ? [
          {
            id: ownerId,
            title: "首件工作",
            parentId: null,
            owner: null,
            paths: [],
            summary: "",
            docs: [],
          },
        ]
      : [],
    tasks: [
      {
        id: taskId,
        title: "补齐 README 快速开始",
        areaId: ownerId,
        parentId: null,
        acceptance: `目标：${brief}\n交付一份可运行的快速开始说明；按说明验证一遍，并记录结果。`,
      },
    ],
  }),
  proposal: (ownerId, [docsTask, coreTask]) => ({
    areas: [
      {
        id: "core",
        title: "核心",
        parentId: null,
        owner: { kind: "agent", id: ownerId },
        paths: ["src/**"],
        summary: "主要代码。",
        docs: [],
      },
      {
        id: "docs",
        title: "文档",
        parentId: null,
        owner: null,
        paths: ["docs/**"],
        summary: "",
        docs: [],
      },
    ],
    tasks: [
      {
        id: docsTask,
        title: "补齐 README 快速开始",
        areaId: "docs",
        parentId: null,
        acceptance: "新用户 5 分钟可跑起来。",
      },
      {
        id: coreTask,
        title: "为核心模块加基础测试",
        areaId: "core",
        parentId: null,
        acceptance: "覆盖主要导出。",
      },
    ],
  }),
};

const en: ScriptedText = {
  start: (title) => `Starting "${title}". Reading the node context first.`,
  understood: "Acceptance criteria understood; starting the changes.",
  questionTitle: (name) => `${name} asks where the test CAPTCHA_SECRET should live`,
  questionBody:
    "The tests need CAPTCHA_SECRET. Put it in the local .env, or use the in-memory test configuration?",
  questionOptions: ["Local .env", "In-memory configuration"],
  done: (title, files) => `Finished "${title}": ${files} files changed, typecheck and test pass.`,
  reply: (text) => `Got it: "${text}". I will adjust accordingly.`,
  chatReply: (text) =>
    `Got it: "${text}". I read the README and decisions of the relevant nodes; I suggest splitting this into 2–3 verifiable tasks and dispatching them one by one.`,
  realigned: (text) =>
    `Re-aligned to your "${text.slice(0, 30)}": doing that first, the rest paused; running work has been corrected.`,
  reportDone: (title, files) =>
    `"${title}" is done: ${files} files changed, checks pass, waiting for your review.`,
  proposalReply: (areas, tasks) =>
    areas
      ? `I read the repository and propose ${areas} channels with ${tasks} tasks to start, following the module boundaries in the code. The proposal is waiting for you; nothing is written until you accept it.`
      : `I propose ${tasks} small, complete piece of work under the existing project node, so the result can be checked right away. The proposal is waiting for you; nothing is written until you accept it.`,
  firstWork: (ownerId, taskId, brief, needsOwner) => ({
    areas: needsOwner
      ? [
          {
            id: ownerId,
            title: "First work",
            parentId: null,
            owner: null,
            paths: [],
            summary: "",
            docs: [],
          },
        ]
      : [],
    tasks: [
      {
        id: taskId,
        title: "Complete the README quick start",
        areaId: ownerId,
        parentId: null,
        acceptance: `Goal: ${brief}\nDeliver a runnable quick-start guide; follow the instructions once and record the result.`,
      },
    ],
  }),
  proposal: (ownerId, [docsTask, coreTask]) => ({
    areas: [
      {
        id: "core",
        title: "Core",
        parentId: null,
        owner: { kind: "agent", id: ownerId },
        paths: ["src/**"],
        summary: "Main code.",
        docs: [],
      },
      {
        id: "docs",
        title: "Docs",
        parentId: null,
        owner: null,
        paths: ["docs/**"],
        summary: "",
        docs: [],
      },
    ],
    tasks: [
      {
        id: docsTask,
        title: "Complete the README quick start",
        areaId: "docs",
        parentId: null,
        acceptance: "A new user is up and running in 5 minutes.",
      },
      {
        id: coreTask,
        title: "Add basic tests for the core module",
        areaId: "core",
        parentId: null,
        acceptance: "The main exports are covered.",
      },
    ],
  }),
};

export function scriptedText(language: Language | undefined): ScriptedText {
  return language === "en" ? en : zh;
}
