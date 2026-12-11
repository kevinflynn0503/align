import {
  conversationPath,
  parseConversation,
  type Conversation,
  type ConversationInput,
  type ConversationView,
} from "@align/contracts";
import { createHash } from "node:crypto";
import type { ProjectContentFiles } from "./project-content.js";
import type { WorkflowFiles } from "./workflow.js";

const revisionOf = (raw: string) => createHash("sha256").update(raw).digest("hex");

export class ConversationFiles {
  constructor(
    private content: ProjectContentFiles,
    private work: WorkflowFiles,
  ) {}
  async read(id: string): Promise<ConversationView | null> {
    const raw = await this.content.read(conversationPath(id));
    if (raw === null) return null;
    const conversation = parseConversation(raw);
    if (conversation.id !== id) throw new Error("Conversation identity does not match its file");
    return { conversation, revision: revisionOf(raw) };
  }
  async list(): Promise<ConversationView[]> {
    const paths = await this.content.conversationFiles();
    const views = await Promise.all(
      paths.map((path) => this.read(path.split("/").at(-1)!.slice(0, -5))),
    );
    return views
      .filter((v): v is ConversationView => v !== null)
      .sort((a, b) => b.conversation.updatedAt.localeCompare(a.conversation.updatedAt));
  }
  async save(input: ConversationInput, expectedRevision: string | null): Promise<ConversationView> {
    const path = conversationPath(input.id);
    const raw = await this.content.read(path);
    if ((raw === null ? null : revisionOf(raw)) !== expectedRevision)
      throw new Error("CONVERSATION_CONFLICT");
    const old = raw === null ? null : parseConversation(raw);
    if (input.agentId && !(await this.work.readAgents()).some((a) => a.id === input.agentId))
      throw new Error("The selected Agent is unavailable");
    if (input.workId) await this.work.contentWork(input.workId);
    const at = new Date().toISOString();
    const conversation: Conversation = {
      ...old,
      ...input,
      version: 1,
      createdAt: old?.createdAt ?? at,
      updatedAt: at,
    };
    const content = JSON.stringify(conversation, null, 2) + "\n";
    parseConversation(content);
    await this.content.write(path, content, raw);
    const readback = await this.read(input.id);
    if (!readback || readback.revision !== revisionOf(content))
      throw new Error("CONVERSATION_READBACK_CONFLICT");
    return readback;
  }
}
