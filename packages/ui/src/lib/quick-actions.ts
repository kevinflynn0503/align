/*
 * The one list of scenario quick actions (onboarding.md §3). A button is a
 * prompt: "send" posts it as written, "fill" puts its opening in the input for
 * the person to finish. Screens never define buttons themselves; they ask for
 * their scenario and read from here. Prompts are written for the Agent and go
 * out in the project's language, so every entry carries both.
 */

export type QuickScenario =
  "guide-materials" | "guide-building" | "coordinator" | "channel" | "task" | "app";

/** What a precondition may look at: facts the current screen already holds. */
export interface QuickContext {
  /** Tasks of this channel waiting to be dispatched. */
  undispatched: number;
  /** Tasks of this channel that are stuck: waiting on a person, or cut short. */
  blocked: number;
}

export interface QuickAction {
  id: string;
  /** Button text, a `msg()` key. */
  label: string;
  prompt: { zh: string; en: string };
  kind: "send" | "fill";
  scenarios: readonly QuickScenario[];
  /** The button appears only while this holds; absent means always. */
  when?: (ctx: QuickContext) => boolean;
}

export const QUICK_ACTIONS: readonly QuickAction[] = [
  {
    id: "guide-read-repo",
    label: "先读一遍仓库再提方案",
    kind: "send",
    scenarios: ["guide-materials"],
    prompt: {
      zh: "请先读一遍这个仓库，再提出项目的频道和任务方案。",
      en: "Please read through this repository first, then propose the project's channels and tasks.",
    },
  },
  {
    id: "guide-say-goal",
    label: "我想先说要做什么",
    kind: "fill",
    scenarios: ["guide-materials"],
    prompt: { zh: "我想做的是：", en: "What I want to build: " },
  },
  {
    id: "guide-one-thing",
    label: "只先做一件事",
    kind: "send",
    scenarios: ["guide-materials"],
    prompt: {
      zh: "先只做一件事：挑出最值得先做的一项，只围绕它搭建。",
      en: "Start with just one thing: pick the most worthwhile item and set up only around it.",
    },
  },
  {
    id: "guide-finer-channels",
    label: "频道分得再细一点",
    kind: "send",
    scenarios: ["guide-building"],
    prompt: {
      zh: "频道请分得再细一点，按职责拆开。",
      en: "Please split the channels more finely, one per responsibility.",
    },
  },
  {
    id: "guide-fewer-channels",
    label: "合并成更少的频道",
    kind: "send",
    scenarios: ["guide-building"],
    prompt: {
      zh: "请把频道合并成更少的几个。",
      en: "Please merge the channels into fewer ones.",
    },
  },
  {
    id: "guide-risks",
    label: "说说你看到的风险",
    kind: "send",
    scenarios: ["guide-building"],
    prompt: {
      zh: "说说你在这个仓库和方案里看到的风险。",
      en: "Tell me the risks you see in this repository and in the plan.",
    },
  },
  {
    id: "coordinator-report",
    label: "汇报当前进展",
    kind: "send",
    scenarios: ["coordinator"],
    prompt: {
      zh: "汇报一下当前进展：哪些完成了，哪些在做，哪些卡住了。",
      en: "Report the current progress: what is done, what is in progress, what is stuck.",
    },
  },
  {
    id: "coordinator-split-next",
    label: "拆分下一批任务",
    kind: "send",
    scenarios: ["coordinator"],
    prompt: {
      zh: "根据当前进展，拆分下一批任务并推荐负责人。",
      en: "Based on current progress, split the next batch of tasks and recommend owners.",
    },
  },
  {
    id: "coordinator-new-app",
    label: "新建一个应用：",
    kind: "fill",
    scenarios: ["coordinator"],
    prompt: { zh: "新建一个应用：", en: "Create an app: " },
  },
  {
    id: "coordinator-ui-kit",
    label: "整理组件库",
    kind: "send",
    scenarios: ["coordinator"],
    prompt: {
      zh: "为这个项目整理一个组件库：从代码里找出可复用的界面组件，生成预览并登记。",
      en: "Build a component library for this project: find the reusable UI components in the code, generate previews and register them.",
    },
  },
  {
    id: "coordinator-tidy-context",
    label: "整理项目上下文",
    kind: "send",
    scenarios: ["coordinator"],
    prompt: {
      zh: "整理一下项目上下文：检查文档是否过时或重复，给出整理建议。",
      en: "Tidy the project context: check for outdated or duplicate documents and suggest cleanups.",
    },
  },
  {
    id: "channel-split",
    label: "拆分这个频道的任务",
    kind: "send",
    scenarios: ["channel"],
    prompt: {
      zh: "把这个频道里的工作拆成可验证的任务。",
      en: "Split the work in this channel into verifiable tasks.",
    },
  },
  {
    id: "channel-dispatch",
    label: "派发待办",
    kind: "send",
    scenarios: ["channel"],
    when: (ctx) => ctx.undispatched > 0,
    prompt: {
      zh: "把这个频道里还没派发的待办任务派发出去。",
      en: "Dispatch the to-do tasks in this channel that have not been dispatched yet.",
    },
  },
  {
    id: "channel-blocked",
    label: "看看卡住的任务",
    kind: "send",
    scenarios: ["channel"],
    when: (ctx) => ctx.blocked > 0,
    prompt: {
      zh: "看看这个频道里卡住的任务，说明原因并建议下一步。",
      en: "Look at the stuck tasks in this channel, explain why, and suggest next steps.",
    },
  },
  {
    id: "task-subtasks",
    label: "拆成子任务",
    kind: "send",
    scenarios: ["task"],
    prompt: {
      zh: "把这个任务拆成更小的可验证子任务。",
      en: "Split this task into smaller verifiable subtasks.",
    },
  },
  {
    id: "task-acceptance",
    label: "补充验收标准",
    kind: "send",
    scenarios: ["task"],
    prompt: {
      zh: "为这个任务补充明确、可检查的验收标准。",
      en: "Add clear, checkable acceptance criteria to this task.",
    },
  },
  {
    id: "task-hand-to",
    label: "交给…",
    kind: "fill",
    scenarios: ["task"],
    prompt: { zh: "把这个任务交给：", en: "Hand this task to: " },
  },
  {
    id: "app-change",
    label: "改一下这个应用：",
    kind: "fill",
    scenarios: ["app"],
    prompt: { zh: "改一下这个应用：", en: "Change this app: " },
  },
  {
    id: "app-pin",
    label: "固定到当前频道",
    kind: "send",
    scenarios: ["app"],
    prompt: {
      zh: "把这个应用固定到当前频道。",
      en: "Pin this app to the current channel.",
    },
  },
];

/** While the person steers a running build, these stay usable: the Host delivers the message into the turn. */
export const STEERS_RUNNING: ReadonlySet<QuickScenario> = new Set(["guide-building"]);

export function quickActionsFor(scenario: QuickScenario, ctx: QuickContext): QuickAction[] {
  return QUICK_ACTIONS.filter((a) => a.scenarios.includes(scenario) && (a.when?.(ctx) ?? true));
}

/** The prompt in the project's language. */
export function quickPrompt(action: QuickAction, language: "zh" | "en"): string {
  return action.prompt[language];
}
