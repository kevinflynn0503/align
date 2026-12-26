import type { InboxItem, RejectDelivery, RunOutcome } from "./objects.js";

/** Why a provider stopped the turn it was asked for (32 §5.2). */
export type StopReason = "end_turn" | "cancelled" | "error";

/** The seven buckets a provider's tool name is sorted into for the timeline. */
export type ToolCategory = "bash" | "read" | "edit" | "write" | "search" | "web" | "other";

/** A tool call is announced when it starts and again when it finishes. */
export type ToolStatus = "running" | "ok" | "error";

export type WritebackSource = "mcp" | "fallback" | "system";

/** One entry on a Run's live stream. Also the raw material of a Task timeline. */
export type TimelineEvent =
  | {
      kind: "message";
      at: string;
      /**
       * `system` is the Host speaking about a write it just made for the Agent
       * (32 §8.2); `changeId` is the `align_change` it can be undone with.
       */
      role: "agent" | "human" | "system";
      text: string;
      changeId?: string;
      writebackSource?: WritebackSource;
    }
  /** The provider's own thinking: Claude `thinking` blocks, Codex reasoning items, ACP thoughts. */
  | { kind: "reasoning"; at: string; text: string }
  | {
      kind: "tool";
      at: string;
      /**
       * The provider's call id. The same id arrives twice — `running` when the
       * call starts and `ok` / `error` when it ends — and a reader collapses
       * the pair by keeping the later one.
       */
      id: string;
      /** The runtime's own tool name (`Bash`, `Read`, `shell`, `apply_patch`, …). */
      name: string;
      category: ToolCategory;
      /** The provider's arguments, verbatim: an object, a command string, whatever it sent. */
      input: unknown;
      /** What the call returned, truncated by the runtime. */
      output?: string;
      /** The runtime cut `output` short. */
      outputTruncated?: boolean;
      status: ToolStatus;
      durationMs?: number;
    }
  /**
   * A file in the conversation: one the person attached (`human`), or one the
   * agent handed over (`agent`, stored with the Run). `path` is absolute on
   * the Host's machine; read it through `Host.readRunFile`.
   */
  | {
      kind: "file";
      at: string;
      role: "agent" | "human";
      name: string;
      path: string;
      contentType: string;
      size: number;
    }
  /** A file the turn changed, as the runtime reported it. */
  | { kind: "diff"; at: string; path: string; additions: number; deletions: number; patch?: string }
  | {
      kind: "turn";
      at: string;
      phase: "started" | "stopped";
      turnId: string;
      stopReason?: StopReason;
    }
  /** The Host narrating, not the provider. */
  | { kind: "progress"; at: string; text: string }
  /** The runtime or the daemon reporting a failure inside the Run. */
  | { kind: "error"; at: string; text: string }
  | { kind: "inbox"; at: string; item: InboxItem }
  | { kind: "inbox_resolved"; at: string; itemId: string; answer: string }
  /** `outcome` is the whole `RunOutcome` union: a restart writes `interrupted` here too. */
  | { kind: "status"; at: string; outcome: RunOutcome; summary?: string }
  /** What a person decided about the Run's change (32 §9). */
  | {
      kind: "review";
      at: string;
      decision: "merged" | "rejected";
      reason?: string;
      /** Where a rejection reason went when it was decided (`Review.rejectDelivery`). */
      delivery?: RejectDelivery;
    }
  | {
      kind: "usage";
      at: string;
      inputTokens: number;
      outputTokens: number;
      costUsd?: number;
      /**
       * What the two token numbers mean (extensions-collaboration.md §13.5):
       * `turn` = this report's own consumption, `total` = a running total of
       * the provider session, `context` = how full the context window is.
       * Only `turn` numbers, plus `turn` below, may be added up. Absent = not
       * known, and a summary leaves the report out rather than guess.
       */
      basis?: "turn" | "total" | "context";
      /** The increment this report adds, when a `total` source also sends one. */
      turn?: { inputTokens: number; outputTokens: number };
    };

export type Collection =
  | "project"
  | "areas"
  | "tasks"
  | "agents"
  | "people"
  | "runs"
  | "workspaces"
  | "inbox"
  | "reviews"
  | "tables"
  | "annotations"
  | "runtimes"
  | "files"
  | "understanding"
  | "channelPins"
  | "personalApps"
  | "memories"
  | "board";

/** Coarse invalidation signal; the UI refetches the named collection. */
export interface Change {
  readonly collection: Collection;
  readonly ids?: readonly string[];
}

export type Unsubscribe = () => void;
