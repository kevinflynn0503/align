import type { QuestionItem } from "@align/contracts";
import { hostText } from "@align/contracts";
import { randomUUID } from "node:crypto";

import type { RunStore } from "../../work/run-store.js";
import type { AskInput } from "./registry.js";

/**
 * `task ask` parks a Run on an Inbox item until a person answers it. The Run
 * shows as `waiting_human` while it waits and goes back to `running` after,
 * which is what puts its Task on "waiting" in the board.
 */

/** How long a Run may sit on a question before it is told nobody answered. */
const PARK_MS = 30 * 60_000;

/**
 * What a waiting `task ask` gets back: the person's text verbatim (an empty
 * string is a real answer). `null` means nobody answered: the Run ended or the
 * park expired.
 */
export type AskResult =
  | { readonly kind: "question"; readonly answer: string }
  | {
      readonly kind: "question";
      readonly answer: null;
      readonly timedOut: true;
      readonly message: string;
    };

interface Pending {
  resolve: (answer: string | null) => void;
  runId: string;
}

export class PendingAsks {
  readonly #pending = new Map<string, Pending>(); // inboxItemId -> waiter

  constructor(private readonly store: RunStore) {}

  async park(input: AskInput): Promise<AskResult> {
    const text = hostText(input.language);
    const now = () => new Date().toISOString();
    const base = {
      id: randomUUID(),
      runId: input.runId,
      taskId: input.taskId,
      agentId: input.agentId,
      createdAt: now(),
      title: input.title,
      body: input.body,
    };
    const item: QuestionItem = { ...base, kind: "question", options: [...input.options] };
    this.store.inbox.set(item.id, item);
    this.store.emit("inbox", [item.id]);
    this.store.push(input.runId, { kind: "inbox", at: now(), item });
    this.store.updateRun(input.runId, { outcome: "waiting_human" });
    this.store.push(input.runId, { kind: "status", at: now(), outcome: "waiting_human" });
    const answer = await new Promise<string | null>((resolve) => {
      this.#pending.set(item.id, { resolve, runId: input.runId });
      setTimeout(() => {
        if (this.#pending.delete(item.id)) resolve(null);
      }, PARK_MS).unref();
    });
    if (this.store.runs.get(input.runId)?.outcome === "waiting_human") {
      this.store.updateRun(input.runId, { outcome: "running" });
      this.store.push(input.runId, { kind: "status", at: now(), outcome: "running" });
    }
    return answer === null
      ? { kind: "question", answer: null, timedOut: true, message: text.events.askTimedOut }
      : { kind: "question", answer };
  }

  /** A person answered. `false` means nothing was waiting on that item. */
  answer(itemId: string, answer: string): boolean {
    const p = this.#pending.get(itemId);
    if (!p) return false;
    this.#pending.delete(itemId);
    p.resolve(answer);
    return true;
  }

  /** Release every waiter of `runId`, or all of them when it is omitted. */
  releaseAll(runId?: string): void {
    for (const [itemId, p] of this.#pending)
      if (runId === undefined || p.runId === runId) {
        p.resolve(null);
        this.#pending.delete(itemId);
      }
  }
}
