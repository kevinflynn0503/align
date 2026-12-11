import { type AgentInput, type FrontDeskConfig, providerForRuntime } from "@align/contracts";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import type { RecentProject } from "@align/contracts";

const run = promisify(execFile);

/*
 * The front desk (architecture.md §1.2): one Agent for the whole machine, with one long
 * conversation across projects. It lives in a project of its own under the state directory,
 * `<stateDir>/desk`, so conversations, sessions, runs and tools work exactly as in any project;
 * that project is never listed among the person's projects.
 */

export const DESK_DIR = "desk";
/** The front desk's Agent id inside its project. */
export const DESK_AGENT_ID = "front-desk";
/** What the front desk reads to know the person's projects; rewritten on every open. */
export const DESK_PROJECTS_FILE = "projects.md";

export const deskRoot = (stateDir: string): string => join(stateDir, DESK_DIR);

/** Creates the desk directory as an empty repository the first time. */
export async function ensureDeskRepository(stateDir: string): Promise<string> {
  const root = deskRoot(stateDir);
  await mkdir(root, { recursive: true });
  if (!existsSync(join(root, ".git"))) await run("git", ["init", "-q"], { cwd: root });
  return root;
}

export async function writeDeskProjects(
  root: string,
  projects: readonly RecentProject[],
): Promise<void> {
  const lines = projects.map((p) => `- ${p.name}: ${p.repoRoot}`);
  await writeFile(
    join(root, DESK_PROJECTS_FILE),
    `# Projects\n\nThe person's projects on this machine, most recently opened first.\n\n${
      lines.join("\n") || "(none yet)"
    }\n`,
  );
}

export const DESK_INSTRUCTIONS =
  "You are the person's front desk in Align. You can see every project on this machine " +
  `(listed in ${DESK_PROJECTS_FILE} in your working directory) and talk with the person across ` +
  "them. Each project has its own lead who splits and dispatches that project's work; when " +
  "something belongs to one project, say which project and that its lead will take it there.";

/** The front desk's Agent, from the person's front-desk choice. */
export function deskAgent(config: FrontDeskConfig): AgentInput {
  return {
    id: DESK_AGENT_ID,
    name: config.name || "Ada",
    role: "coordinator",
    provider: providerForRuntime(config.runtime),
    runtime: config.runtime,
    model: config.model,
    effort: config.effort,
    isolation: "shared",
    instructions: DESK_INSTRUCTIONS,
  };
}
