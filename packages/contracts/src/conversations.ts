import { validContentRef, type ContentRef, type ContentVersion } from "./content.js";
import type { TurnOptions } from "./host.js";

export interface ConversationSource {
  readonly ref: ContentRef;
  readonly revision?: string;
}
export interface ConversationInput {
  readonly id: string;
  readonly title: string;
  readonly draft: string;
  readonly agentId: string | null;
  readonly workId: string | null;
  readonly sources: readonly ConversationSource[];
}
/** The question and references belong to the project; runtime messages stay with RunStore. */
export interface Conversation extends ConversationInput {
  readonly version: 1;
  /** Hidden from conversation lists; the record and its Runs stay and can be restored. */
  readonly archived?: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface ConversationView {
  readonly conversation: Conversation;
  readonly revision: string;
}
export interface ConversationSendInput {
  readonly id: string;
  readonly requestId: string;
  readonly expectedRevision: string;
  readonly text: string;
  readonly options?: TurnOptions;
}
export interface ConversationTurnInput {
  readonly id: string;
  readonly conversationId: string;
  readonly agentId: string;
  readonly text: string;
  readonly sources: readonly ContentVersion[];
  readonly createdAt: string;
  readonly questionRevision: string;
}
export function conversationPath(id: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id))
    throw new Error("Invalid conversation identity");
  return `.work/conversations/${id}.json`;
}
export function parseConversation(content: string): Conversation {
  const c = JSON.parse(content) as Conversation;
  if (
    !c ||
    c.version !== 1 ||
    typeof c.title !== "string" ||
    c.title.length > 500 ||
    !(c.archived === undefined || typeof c.archived === "boolean") ||
    typeof c.draft !== "string" ||
    c.draft.length > 1_000_000 ||
    !(c.agentId === null || typeof c.agentId === "string") ||
    !(c.workId === null || typeof c.workId === "string") ||
    !Array.isArray(c.sources) ||
    c.sources.length > 128 ||
    c.sources.some(
      (s) =>
        !s ||
        !validContentRef(s.ref) ||
        (s.revision !== undefined && !/^[a-f0-9]{64}$/.test(s.revision)),
    ) ||
    typeof c.createdAt !== "string" ||
    typeof c.updatedAt !== "string"
  )
    throw new Error("Invalid conversation record");
  conversationPath(c.id);
  return c;
}
