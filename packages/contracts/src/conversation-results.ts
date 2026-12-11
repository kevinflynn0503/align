import type { ContentRef, ContentVersion } from "./content.js";
import type { ConversationSource } from "./conversations.js";

export interface PublishConversationResultInput {
  conversationId: string;
  runId: string;
}
/** Immutable provenance; the referenced note remains the only editable body. */
export interface ConversationResult {
  version: 1;
  id: string;
  conversationId: string;
  runId: string;
  nativeTurnIds: readonly string[];
  agentId: string;
  inputSnapshotId: string;
  sources: readonly ConversationSource[];
  ref: ContentRef & { kind: "note" };
  generatedRevision: string;
  createdAt: string;
}
export interface ConversationResultView {
  result: ConversationResult;
  generated: ContentVersion;
  /** Null means the user removed the note; publishing again must not silently recreate it. */
  current: ContentVersion | null;
}
export async function conversationResultId(input: PublishConversationResultInput): Promise<string> {
  const bytes = new TextEncoder().encode(`${input.conversationId}\0${input.runId}`);
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return `result-${Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
