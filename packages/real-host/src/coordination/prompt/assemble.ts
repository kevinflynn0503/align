import type { Agent, Area, Language, Project, Task } from "@align/contracts";
import { join } from "node:path";
import { readHostResource } from "../resources.js";

import {
  coordinatorPrompt,
  dispatchPrompt,
  nodeChainBlock,
  type NodeLine,
  rolePrompt,
} from "../prompt.js";

/**
 * Layered system prompt of docs/product/32 §6.2.
 *
 * `systemPrompt` = ① product runtime template (+ coordinator paragraph, §8.2)
 *                  + ② Agent.instructions
 * `firstMessage` = ③ node context (root → leaf) + ④ task + ⑤ follow-up
 *
 * Headings and labels come from `dispatchPrompt` / `rolePrompt` so this file
 * does not fork the bilingual chrome in `prompt.ts`.
 */

export interface RuntimeFacts {
  readonly taskId: string;
  readonly workspace: string;
  readonly commandFamilies: string | readonly string[];
  readonly nodeDecisionsPath: string;
}

/** Which role paragraph section ① carries; `worker` adds none. */
export type PromptRole = "worker" | "coordinator";

export interface AssemblePromptInput {
  readonly lang: Language;
  readonly runtime: RuntimeFacts;
  readonly role?: PromptRole | undefined;
  /** The lead's live roster section, already rendered; only the coordinator's Runs get one. */
  readonly roster?: string | undefined;
  readonly agentInstructions: string;
  /** The node chain root → leaf with goals and labels (coordination.md §2). */
  readonly nodes?: readonly NodeLine[] | undefined;
  readonly contextFiles: readonly { path: string; content: string }[];
  /** Relevant team / channel memories automatically injected for this Run. */
  readonly memories?:
    | readonly { readonly title: string; readonly body: string; readonly channelTag?: string }[]
    | undefined;
  readonly task: {
    readonly title: string;
    readonly goal?: string;
    readonly acceptance: string;
    readonly areaPath: string;
    readonly paths: readonly string[];
    /** The task's own type and state labels from the project definition. */
    readonly type?: string | undefined;
    readonly state?: string | undefined;
  };
  readonly followUp?: string | undefined;
  readonly checks: readonly string[];
  /** `project.setup`, for a Run that starts in a fresh worktree of its own. */
  readonly setup?: readonly string[] | undefined;
}

interface PromptChrome {
  readonly task: string;
  readonly context: string;
  readonly scope: string;
  readonly followUp: string;
  readonly area: string;
  readonly noArea: string;
  readonly acceptance: string;
  readonly scopeLead: string;
}

const S = {
  instr: "[[INSTR]]",
  title: "[[TITLE]]",
  accept: "[[ACCEPT]]",
  area: "[[AREA]]",
  path: "[[PATH]]",
  ctxPath: "[[CTXPATH]]",
  ctxBody: "[[CTXBODY]]",
  follow: "[[FOLLOW]]",
  check: "[[CHECK]]",
} as const;

const chromeCache = new Map<Language, PromptChrome>();

function stubAgent(instructions: string): Agent {
  return {
    id: "a",
    name: "a",
    provider: "codex",
    model: "",
    instructions,
    isolation: "worktree",
    effort: "",
    archived: false,
  };
}

function stubProject(lang: Language, checks: readonly string[]): Project {
  return {
    id: "p",
    name: "p",
    repoRoot: "/",
    checks: [...checks],
    defaultProvider: "codex",
    coordinatorId: null,
    language: lang,
  };
}

function stubTask(title: string, acceptance: string): Task {
  return {
    id: "t",
    title,
    areaId: "a",
    parentId: null,
    status: "todo",
    assignee: null,
    acceptance,
    createdAt: "",
    updatedAt: "",
  };
}

function stubArea(title: string, paths: readonly string[]): Area {
  return {
    id: "a",
    title,
    parentId: null,
    owner: null,
    paths: [...paths],
    dir: "a",
    summary: "",
    docs: [],
  };
}

function headingLines(text: string): string[] {
  return text.split("\n").filter((line) => line.startsWith("# "));
}

function lineContaining(text: string, needle: string): string {
  const line = text.split("\n").find((entry) => entry.includes(needle));
  if (!line) throw new Error(`prompt chrome missing ${needle}`);
  return line;
}

function promptChrome(lang: Language): PromptChrome {
  const cached = chromeCache.get(lang);
  if (cached) return cached;
  const full = dispatchPrompt({
    project: stubProject(lang, [S.check]),
    task: stubTask(S.title, S.accept),
    agent: stubAgent(S.instr),
    areaChain: [stubArea(S.area, [S.path])],
    context: [{ path: S.ctxPath, content: S.ctxBody }],
    followUp: S.follow,
  });
  const heads = headingLines(full);
  if (heads.length < 6) throw new Error("dispatchPrompt chrome changed");
  const empty = dispatchPrompt({
    project: stubProject(lang, []),
    task: stubTask(S.title, ""),
    agent: stubAgent(""),
    areaChain: [],
    context: [],
  });
  const areaLine = lineContaining(full, S.area);
  const area = areaLine.replace(S.area, "");
  const noAreaLine = empty.split("\n").find((line) => line.startsWith(area));
  const lines = full.split("\n");
  const acceptAt = lines.findIndex((line) => line.includes(S.accept));
  const chrome: PromptChrome = {
    task: heads[1]!,
    context: heads[2]!,
    scope: heads[3]!,
    followUp: heads[5]!,
    area,
    noArea: noAreaLine ? noAreaLine.slice(area.length) : "",
    acceptance: (acceptAt > 0 ? lines[acceptAt - 1] : "") ?? "",
    scopeLead: lines.find((line, i) => lines[i + 1] === `- ${S.path}`) ?? "",
  };
  chromeCache.set(lang, chrome);
  return chrome;
}

function formatList(lang: Language, items: readonly string[]): string {
  if (!items.length) {
    const chrome = promptChrome(lang);
    return chrome.noArea;
  }
  return items.map((item) => `\`${item}\``).join(lang === "zh" ? "、" : ", ");
}

function familiesOf(lang: Language, value: RuntimeFacts["commandFamilies"]): string {
  return typeof value === "string" ? value : formatList(lang, value);
}

function readRuntimeTemplate(lang: Language): string {
  const name = lang === "en" ? "runtime.en.md" : "runtime.md";
  const here = import.meta.dirname;
  const candidates = [join(here, name), join(here, "../../../src/coordination/prompt", name)];
  return readHostResource(name, candidates);
}

function applyPlaceholders(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? `{{${key}}}`);
}

/** ① Product runtime prompt, with `{{placeholders}}` filled. */
export function renderRuntime(
  lang: Language,
  runtime: RuntimeFacts,
  checks: readonly string[],
): string {
  return applyPlaceholders(readRuntimeTemplate(lang), {
    taskId: runtime.taskId,
    workspace: runtime.workspace,
    commandFamilies: familiesOf(lang, runtime.commandFamilies),
    checks: formatList(lang, checks),
    nodeDecisionsPath: runtime.nodeDecisionsPath,
  }).trimEnd();
}

function roleBlock(lang: Language, instructions: string): string {
  return rolePrompt({ instructions }, lang);
}

function firstMessage(input: AssemblePromptInput, chrome: PromptChrome): string {
  const parts: string[] = [];
  const chain = nodeChainBlock(input.lang, input.nodes ?? [], {
    ...(input.task.type ? { type: input.task.type } : {}),
    ...(input.task.state ? { state: input.task.state } : {}),
  });
  if (chain) parts.push(chain);
  const readable = input.contextFiles.filter((file) => file.content.trim());
  if (readable.length) {
    parts.push(
      `${chrome.context}\n` +
        readable.map((file) => `## ${file.path}\n${file.content.trim()}`).join("\n\n"),
    );
  }
  const memories = (input.memories ?? []).filter((m) => m.title.trim() || m.body.trim());
  if (memories.length) {
    const heading = input.lang === "en" ? "# Team memories" : "# 团队与频道记忆";
    parts.push(
      `${heading}\n` +
        memories
          .map((m) => {
            const tag = m.channelTag ? ` [${m.channelTag}]` : "";
            return m.title && m.body
              ? `- **${m.title}**${tag}: ${m.body}`
              : `- ${m.title || m.body}${tag}`;
          })
          .join("\n"),
    );
  }
  parts.push(
    [
      chrome.task,
      `**${input.task.title}**`,
      `${chrome.area}${input.task.areaPath || chrome.noArea}`,
      input.task.goal?.trim() ? `\n${input.task.goal.trim()}` : "",
      input.task.acceptance.trim() ? `\n${chrome.acceptance}\n${input.task.acceptance.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
  if (input.task.paths.length) {
    parts.push(
      `${chrome.scope}\n${chrome.scopeLead}\n${input.task.paths.map((path) => `- ${path}`).join("\n")}`,
    );
  }
  if (input.followUp) parts.push(`${chrome.followUp}\n${input.followUp.trim()}`);
  return parts.join("\n\n");
}

/** A fresh worktree has no installed dependencies; the project says how to prepare one. */
function setupBlock(lang: Language, setup: readonly string[]): string {
  const commands = setup.map((command) => command.trim()).filter(Boolean);
  if (!commands.length) return "";
  const lead =
    lang === "en"
      ? "This run starts in a fresh git worktree. Prepare it first with the project's setup commands:"
      : "本次在一个新的 git 工作树里开始。先用项目的准备命令把它准备好：";
  return `${lead}\n${commands.map((command) => `- \`${command}\``).join("\n")}`;
}

export function assemblePrompt(input: AssemblePromptInput): {
  systemPrompt: string;
  firstMessage: string;
} {
  const chrome = promptChrome(input.lang);
  const system = [
    renderRuntime(input.lang, input.runtime, input.checks),
    setupBlock(input.lang, input.setup ?? []),
    input.role === "coordinator" ? coordinatorPrompt(input.lang) : "",
    input.role === "coordinator" ? (input.roster ?? "") : "",
    roleBlock(input.lang, input.agentInstructions),
  ]
    .filter(Boolean)
    .join("\n\n");
  return { systemPrompt: system, firstMessage: firstMessage(input, chrome) };
}
