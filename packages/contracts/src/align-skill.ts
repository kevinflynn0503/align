import type { Language } from "./objects.js";

/**
 * The product Skill `align` (docs/product/32 §6.3). `SKILL.md` says when to
 * use which command family, the stop-point rule and the completion rule; the
 * caller writes `guide` beside it as `command-guide.md` (rendered from the
 * command registry — do not duplicate that table here).
 */

export const ALIGN_SKILL_NAME = "align";

// Skills are written in English whatever the project's language: they are instructions for
// the agent, which answers the person in the project's language (see align-core).
const TEXT: {
  description: string;
  title: string;
  intro: string;
  sections: readonly [string, string][];
} = {
  description:
    "Use when an Align task needs the align commands: read the task, report progress, ask the person, coordinate through the blackboard, record decisions, declare completion. Says which command family to use when, plus stop-point and completion discipline; full arguments are in command-guide.md.",
  title: "# align",
  intro:
    "Command family cheat sheet. Call the built-in `align` MCP tools directly (for example `task_get`, `task_progress`); use the `align` shell CLI only when no MCP tools exist, because sandboxed shells may block localhost. Every command is available to every run; full arguments are in `command-guide.md` next to this file. Full procedures live in the `align-core`, `align-coordinator`, `align-channel-worker` and related skills and are not repeated here.",
  sections: [
    [
      "## When to use which command family",
      [
        "- Read: `task_get` (CLI: `align task get`) for the task and its acceptance; `area_get`, `area_list`, `task_list`, `agent_list` for structure and the team.",
        "- Speak: `task_progress` (CLI: `align task progress`) for one line of progress; `task_ask` (CLI: `align task ask`) when the person must decide and you will wait. Do not use ask for ordinary progress.",
        "- Coordinate: `board_read`, `board_claim`, `board_post` (CLI: `align board read` / `align board claim` / `align board post`) to read progress, claim paths, hand off or report blockers.",
        "- Record: `task_decision` (CLI: `align task decision`) for trade-offs; `context_register` and `context_health` for context; `memory_list` and `memory_save` for cross-project memory; `note_list`, `note_read` and `note_write` for the project's notes.",
        "- Finish: `task_done` (CLI: `align task done --summary`). It sends the task to review and a person or the Host decides whether it is done; a reviewer uses `review_verdict` to hand in a verdict on a candidate.",
        "- Organise work: `area_create`, `task_create`, `task_update`, `task_dispatch`, `task_send`, `task_wait` (CLI: `align task send` / `align task wait`) create channels and tasks, edit them, dispatch and message directly; `plan_propose` hands a plan to the person to review; `brief_get` and `brief_update` read and write the shared understanding; `report` reports to the person. Any run may call any of them.",
      ].join("\n"),
    ],
    [
      "## Stop-point discipline",
      [
        "After `task_send` (CLI: `align task send --wait`) or `task_wait` (CLI: `align task wait`) returns, act only on the stop point it returned.",
        "Never poll, never send another wait just to check, and never guess whether the other side has seen the message.",
      ].join("\n"),
    ],
    [
      "## Completion discipline",
      [
        "1. Run the project's check commands first; all must pass.",
        '2. Then call `task_done` (CLI: `align task done --summary "…"`), with a summary of what changed, how it was verified and what risks remain.',
        "3. Do not commit or push yourself; changes in the working directory are collected for a human to review.",
        '4. Record decisions worth remembering with `task_decision` (CLI: `align task decision "…"`); the Host appends them to the owning node\'s decisions file, so never write `.work/` yourself.',
      ].join("\n"),
    ],
    [
      "## Command table",
      "The current command table is in `command-guide.md` next to this file, rendered from the command registry.",
    ],
  ],
};

/**
 * Front-matter + body for the `align` Skill, always in English (`lang` is accepted for callers
 * that pass the project's language and is not used). `guide` is written separately.
 */
export function renderAlignSkill(lang: Language, guide: string): { skillMd: string } {
  void lang;
  void guide;
  const t = TEXT;
  const body = [t.title, "", t.intro, "", ...t.sections.flatMap(([h, p]) => [h, "", p, ""])].join(
    "\n",
  );
  return {
    skillMd:
      `---\nname: ${ALIGN_SKILL_NAME}\ndescription: ${JSON.stringify(t.description)}\n---\n\n${body}`.trimEnd() +
      "\n",
  };
}
