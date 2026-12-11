import type { Understanding, UnderstandingEntry, UnderstandingSection } from "@align/contracts";

/*
 * 共同理解 on disk (36 §3.3, §8): one Markdown file with four fixed headings.
 * The project's lives at `.work/understanding/project.md`; an Area's beside its
 * README. Each section's first line is a comment naming who wrote it last and
 * when, so the panel can say "你改的" or "前台写的" without a database.
 */

export const SECTIONS: readonly UnderstandingSection[] = ["goal", "boundaries", "current", "open"];

const HEADINGS: Record<UnderstandingSection, string> = {
  goal: "目标",
  boundaries: "边界与约束",
  current: "当前理解",
  open: "未决问题",
};

const EMPTY: UnderstandingEntry = { text: "", source: "agent", updatedAt: null };

export function parseUnderstanding(markdown: string, areaId: string | null): Understanding {
  const out: Record<UnderstandingSection, UnderstandingEntry> = {
    goal: EMPTY,
    boundaries: EMPTY,
    current: EMPTY,
    open: EMPTY,
  };
  const parts = markdown.split(/^## /m).slice(1);
  for (const part of parts) {
    const [heading, ...rest] = part.split("\n");
    const section = SECTIONS.find((s) => HEADINGS[s] === heading?.trim());
    if (!section) continue;
    let body = rest.join("\n").trim();
    let source: "human" | "agent" = "agent";
    let updatedAt: string | null = null;
    const meta = /^<!--\s*source:\s*(human|agent)\s*·\s*([^\s]+)\s*-->\n?/.exec(body);
    if (meta) {
      source = meta[1] as "human" | "agent";
      updatedAt = meta[2] ?? null;
      body = body.slice(meta[0].length).trim();
    }
    out[section] = { text: body, source, updatedAt };
  }
  return { areaId, ...out };
}

export function renderUnderstanding(u: Understanding): string {
  const lines = ["# 共同理解", ""];
  for (const section of SECTIONS) {
    const entry = u[section];
    lines.push(`## ${HEADINGS[section]}`, "");
    if (entry.updatedAt) lines.push(`<!-- source: ${entry.source} · ${entry.updatedAt} -->`);
    if (entry.text) lines.push(entry.text);
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}
