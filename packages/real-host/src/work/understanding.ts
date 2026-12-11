import type { Understanding, UnderstandingEntry, UnderstandingSection } from "@align/contracts";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { withWorkWrite } from "./files/write-queue.js";
import { atomicReplace, currentBytes } from "./workflow-store.js";

/*
 * 共同理解 on disk (36 §3.3, §8): one Markdown file with four fixed headings
 * under `.work/understanding/` — `project.md` for the project, `<id>.md` for a
 * work node. Each section's first line is a comment naming who wrote it last
 * and when, so the panel can say "你改的" or "前台写的" without a database.
 */

export const SECTIONS: readonly UnderstandingSection[] = ["goal", "boundaries", "current", "open"];

const HEADINGS: Record<UnderstandingSection, string> = {
  goal: "目标",
  boundaries: "边界与约束",
  current: "当前理解",
  open: "未决问题",
};

const EMPTY: UnderstandingEntry = { text: "", source: "agent", updatedAt: null };

export function understandingFile(repoRoot: string, areaId: string | null): string {
  return join(repoRoot, ".work", "understanding", `${areaId ?? "project"}.md`);
}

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

export async function readUnderstanding(
  file: string,
  areaId: string | null,
): Promise<Understanding> {
  const markdown = await readFile(file, "utf8").catch(() => "");
  return parseUnderstanding(markdown, areaId);
}

/** How many times a write retries after a writer outside this process got in first. */
const ATTEMPTS = 4;

/**
 * Rewrite one section of a project's understanding file.
 *
 * The four sections live in one file and two writers share it — the person
 * through the coordinator panel, the Agent through `align brief update` — so
 * this is a read-modify-write and needs the same three guards every other
 * `.work/` write has (32 §8.2): `withWorkWrite` serializes it against every
 * other write to this project, `atomicReplace` publishes it in one rename so a
 * crash cannot truncate the file, and the bytes it merged from are compared
 * again just before that rename. A writer outside this process (an Agent
 * editing the file directly, a second window) therefore cannot have its
 * paragraph silently dropped: the conflict is seen and the merge is redone
 * against the newer bytes.
 */
export async function writeSection(
  root: string,
  file: string,
  areaId: string | null,
  section: UnderstandingSection,
  text: string,
  source: "human" | "agent",
  options: { readonly at?: string } = {},
): Promise<Understanding> {
  const at = options.at ?? new Date().toISOString();
  return withWorkWrite(root, async () => {
    for (let attempt = 1; ; attempt++) {
      const before = await currentBytes(file);
      const next: Understanding = {
        ...parseUnderstanding(before, areaId),
        [section]: { text: text.trim(), source, updatedAt: at },
      };
      await mkdir(dirname(file), { recursive: true });
      try {
        await atomicReplace(file, renderUnderstanding(next), before);
        return next;
      } catch (error) {
        if (
          attempt === ATTEMPTS ||
          !(error instanceof Error) ||
          !error.message.includes("FILE_CONTENT_CONFLICT")
        )
          throw error;
      }
    }
  });
}
