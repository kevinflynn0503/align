import type { InheritSource, Language, PlanningConfig } from "@align/contracts";
import { homedir } from "node:os";

import { HISTORY_SOURCES } from "@align/contracts";

import type { SessionDigest } from "./cli-history.js";
import { gitDigest, todoMarkers } from "./git-history.js";
import { historyDirs, historyReader } from "./history-sources.js";

/**
 * The read-only digest a planning turn is given about what a repository already
 * holds (`method.md` §3.6, §5.2): recent commits and open branches, TODO/FIXME
 * markers, and the local CLI conversations held in this repository. Which of
 * them are collected is `planning.inherit.sources`; how much is `planning.inherit`
 * limits plus a fixed character budget, so the prompt stays small whatever the
 * history holds. Nothing is written, and nothing here reaches the repository.
 */

const HISTORY_NAMES: Record<string, string> = {
  claude: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  gemini: "Gemini CLI",
  kiro: "Kiro",
};
const historyName = (tool: string) => HISTORY_NAMES[tool] ?? tool;

const BUDGET = { git: 5_000, todo: 3_500, session: 6_000 } as const;

const fit = (lines: readonly string[], budget: number): string[] => {
  const out: string[] = [];
  let used = 0;
  for (const line of lines) {
    used += line.length + 1;
    if (used > budget) {
      out.push("…");
      break;
    }
    out.push(line);
  }
  return out;
};

function sessionLines(
  tool: string,
  sessions: readonly SessionDigest[],
  language: Language,
): string[] {
  if (!sessions.length) return [];
  const zh = language === "zh";
  const lines = [
    zh
      ? `## ${tool} 对话（${sessions.length} 段，只含工作目录是本仓库的；每段给标题、第一问和最后几问，用来判断哪些事没做完）`
      : `## ${tool} conversations (${sessions.length}, only those whose working directory is this repository; title, first ask and last asks, to judge what was left unfinished)`,
  ];
  for (const s of sessions) {
    lines.push(`- [${s.id.slice(0, 8)}] ${s.lastAt.slice(0, 10)} ${s.title || s.firstAsk}`);
    if (s.firstAsk && s.firstAsk !== s.title) lines.push(`  ${zh ? "起" : "first"}: ${s.firstAsk}`);
    for (const ask of s.lastAsks) lines.push(`  ${zh ? "末" : "last"}: ${ask}`);
  }
  return fit(lines, BUDGET.session);
}

export interface InheritanceOptions {
  readonly home?: string;
  readonly now?: number;
  readonly language?: Language;
}

/** Markdown the planning prompt embeds; empty when no enabled source has anything. */
export async function collectInheritance(
  root: string,
  planning: Pick<PlanningConfig, "inherit">,
  options: InheritanceOptions = {},
): Promise<string> {
  const { sources, gitLogLimit, cliSessionLimit, cliSessionMaxAgeDays } = planning.inherit;
  const on = (source: InheritSource) => sources.includes(source);
  const language = options.language ?? "zh";
  const zh = language === "zh";
  const home = options.home ?? homedir();
  // The CLIs read their own override first, so the history may not live under the home directory.
  const query = {
    root,
    ...historyDirs(home),
    limit: cliSessionLimit,
    maxAgeDays: cliSessionMaxAgeDays,
    ...(options.now !== undefined ? { now: options.now } : {}),
  };
  const [git, todos, histories] = await Promise.all([
    on("git") ? gitDigest(root, gitLogLimit) : null,
    on("todo") ? todoMarkers(root) : [],
    Promise.all(
      HISTORY_SOURCES.map(
        async (tool) => [tool, on(tool) ? await historyReader(tool)(query) : []] as const,
      ),
    ),
  ]);
  const parts: string[] = [];
  if (git) {
    const lines = [
      zh
        ? `## 提交记录（共 ${git.total} 条，下面是最近的；近期活跃的目录是划分频道和负责人的依据）`
        : `## Commit history (${git.total} commits; the latest are below; recently active directories are the evidence for channels and owners)`,
      ...git.recent.map((l) => `- ${l}`),
    ];
    if (git.hotDirs.length)
      lines.push(
        zh
          ? `近期改动最多的目录：${git.hotDirs.join("、")}`
          : `Most-changed directories: ${git.hotDirs.join(", ")}`,
      );
    if (git.unfinished.length)
      lines.push(
        zh ? "像是没做完的提交：" : "Commits that look unfinished:",
        ...git.unfinished.map((l) => `- ${l}`),
      );
    if (git.branches.length)
      lines.push(
        zh
          ? "未合并的分支（每个对应一个未完成的线索）："
          : "Unmerged branches (each is an unfinished thread):",
        ...git.branches.map((l) => `- ${l}`),
      );
    parts.push(fit(lines, BUDGET.git).join("\n"));
  }
  if (todos.length)
    parts.push(
      fit(
        [
          zh
            ? `## 代码里的 TODO / FIXME（${todos.length} 处，同一主题合并成一个任务）`
            : `## TODO / FIXME in the code (${todos.length}; merge one theme into one task)`,
          ...todos.map((t) => `- ${t.path}:${t.line} ${t.text}`),
        ],
        BUDGET.todo,
      ).join("\n"),
    );
  for (const [tool, list] of histories) {
    const lines = sessionLines(historyName(tool), list, language);
    if (lines.length) parts.push(lines.join("\n"));
  }
  return parts.join("\n\n");
}
