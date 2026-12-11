import type { TurnAttachment } from "@align/contracts";

/*
 * What one turn runs with, when it differs from the Agent. Model and effort are
 * properties of the Agent (32 §12.4); an override is a decision about this turn
 * only, kept in the composer and handed to `say` / `dispatch` as TurnOptions.
 */

/** One of the runtime's own effort words (`Runtime.efforts`); `""` = the Agent's default. */
export type Effort = string;

export interface TurnOverride {
  model?: string | undefined;
  effort?: string | undefined;
  /** Files attached to this message (`say` only). */
  attachments?: TurnAttachment[] | undefined;
}

/** Fallback when the Agent's runtime has not reported its own effort words. */
export const EFFORTS: { value: Effort; label: string }[] = [
  { value: "", label: "默认" },
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
];

/** Providers that honour a reasoning-effort setting today. */
export const EFFORT_AWARE = new Set(["codex", "claude", "opencode"]);

export const hasOverride = (o: TurnOverride): boolean =>
  o.model !== undefined || o.effort !== undefined;
