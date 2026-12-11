import type { FrontDeskConfig } from "@align/contracts";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { CATALOG } from "../runtime/catalog.js";

/** The person's front-desk choice, `<stateDir>/front-desk.json`: per person, never in a repository. */
export const FRONT_DESK_FILE = "front-desk.json";

const text = (value: unknown, label: string): string => {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Error(`front desk ${label} must be text`);
  return value.trim();
};

export function normalizeFrontDesk(input: FrontDeskConfig): FrontDeskConfig {
  const runtime = text(input?.runtime, "runtime");
  if (!CATALOG.some((entry) => entry.runtimeId === runtime))
    throw new Error(`unknown runtime ${runtime || "(empty)"}`);
  const name = text(input.name, "name");
  return {
    runtime,
    model: text(input.model, "model"),
    effort: text(input.effort, "effort"),
    ...(name ? { name } : {}),
  };
}

export async function readFrontDesk(stateDir: string): Promise<FrontDeskConfig | null> {
  try {
    return normalizeFrontDesk(
      JSON.parse(await readFile(join(stateDir, FRONT_DESK_FILE), "utf8")) as FrontDeskConfig,
    );
  } catch {
    return null;
  }
}

export async function writeFrontDesk(
  stateDir: string,
  input: FrontDeskConfig,
): Promise<FrontDeskConfig> {
  const config = normalizeFrontDesk(input);
  await mkdir(stateDir, { recursive: true });
  const file = join(stateDir, FRONT_DESK_FILE);
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`);
  await rename(temporary, file);
  return config;
}
