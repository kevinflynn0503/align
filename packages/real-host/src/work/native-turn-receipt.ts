import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StopReason } from "@align/contracts";

/** Immutable evidence of this Run's first native turn, before any MCP summary fallback. */
export interface NativeTurnReceipt {
  readonly runId: string;
  readonly runtimeId: string;
  readonly sessionId: string | null;
  readonly stop: StopReason;
  readonly finalText: string;
  readonly recordedAt: string;
}

export async function saveNativeTurnReceipt(
  dir: string,
  receipt: NativeTurnReceipt,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  const temporary = join(dir, `.native-turn-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(receipt), { flag: "wx", mode: 0o600 });
    try {
      await link(temporary, join(dir, "native-turn.json"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function readNativeTurnReceipt(
  stateDir: string,
  runId: string,
): Promise<NativeTurnReceipt | null> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(runId)) throw new Error("Invalid Run id");
  try {
    const value: unknown = JSON.parse(
      await readFile(join(stateDir, "runs", runId, "native-turn.json"), "utf8"),
    );
    if (!value || typeof value !== "object") return null;
    const receipt = value as NativeTurnReceipt;
    return receipt.runId === runId &&
      typeof receipt.runtimeId === "string" &&
      typeof receipt.finalText === "string" &&
      typeof receipt.recordedAt === "string" &&
      (receipt.sessionId === null || typeof receipt.sessionId === "string") &&
      ["end_turn", "error", "cancelled", "max_tokens"].includes(receipt.stop)
      ? receipt
      : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
