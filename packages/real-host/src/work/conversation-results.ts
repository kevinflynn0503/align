import {
  contentRevision,
  conversationPath,
  conversationResultId,
  projectNoteTitle,
  type ConversationResult,
  type ConversationResultView,
  type ConversationTurnInput,
  type ContentVersion,
  type PublishConversationResultInput,
  type Run,
  type TimelineEvent,
} from "@align/contracts";
import { ImmutableFiles } from "./immutable-files.js";
import type { ProjectContentFiles } from "./project-content.js";
import type { ContentVersions } from "./content-versions.js";

type Source = { run: Run; input: ConversationTurnInput; events: readonly TimelineEvent[] };
/** Publish one final response per real Run. Notes are editable; generation evidence is immutable. */
export class ConversationResults {
  private records: ImmutableFiles;
  private plans: ImmutableFiles;
  private pending: Promise<unknown> = Promise.resolve();
  constructor(
    root: string,
    stateDir: string,
    private content: ProjectContentFiles,
    private versions: ContentVersions,
    private load: (input: PublishConversationResultInput) => Promise<Source>,
  ) {
    this.records = new ImmutableFiles(root);
    this.plans = new ImmutableFiles(stateDir);
  }
  publish(input: PublishConversationResultInput): Promise<ConversationResultView> {
    const next = this.pending.then(() => this.create(input));
    this.pending = next.catch(() => undefined);
    return next;
  }
  private async decode(raw: string, expectedId: string): Promise<ConversationResult> {
    const result: ConversationResult = JSON.parse(raw);
    if (
      result.version !== 1 ||
      result.id !== expectedId ||
      (await conversationResultId(result)) !== expectedId ||
      result.ref?.kind !== "note" ||
      result.ref.id !== expectedId ||
      typeof result.generatedRevision !== "string" ||
      !Array.isArray(result.sources) ||
      !Array.isArray(result.nativeTurnIds)
    )
      throw new Error("Invalid conversation result provenance");
    conversationPath(result.conversationId);
    const version = await this.versions.read(result.ref, result.generatedRevision);
    if (version.path !== `.work/notes/${expectedId}.md`)
      throw new Error("Result note identity does not match");
    return result;
  }
  private async view(result: ConversationResult): Promise<ConversationResultView> {
    const generated = await this.versions.read(result.ref, result.generatedRevision);
    const raw = await this.content.read(`.work/notes/${result.ref.id}.md`);
    const current = raw === null ? null : await this.versions.read(result.ref);
    return { result, generated, current };
  }
  async list(conversationId: string | null): Promise<readonly ConversationResultView[]> {
    if (conversationId) conversationPath(conversationId);
    const entries = await this.records.list(".work/results");
    const views: ConversationResultView[] = [];
    for (const file of entries) {
      if (!/^result-[a-f0-9]{64}\.json$/.test(file)) continue;
      const raw = await this.records.read(`.work/results/${file}`);
      if (!raw) continue;
      const result = await this.decode(raw, file.slice(0, -5));
      if (conversationId === null || result.conversationId === conversationId)
        views.push(await this.view(result));
    }
    return views.sort((a, b) => a.result.createdAt.localeCompare(b.result.createdAt));
  }
  private async create(input: PublishConversationResultInput): Promise<ConversationResultView> {
    conversationPath(input.conversationId);
    const id = await conversationResultId(input);
    const metadataPath = `.work/results/${id}.json`;
    const completed = await this.records.read(metadataPath);
    if (completed) return this.view(await this.decode(completed, id));
    const { run, input: turn, events } = await this.load(input);
    const body = run.summary;
    const messages = events
      .filter((e) => e.kind === "message" && e.role === "agent")
      .map((e) => (e.kind === "message" ? e.text : ""))
      .join("");
    if (
      run.id !== input.runId ||
      run.conversationId !== input.conversationId ||
      run.outcome !== "done" ||
      !body?.trim() ||
      !messages.includes(body.trim()) ||
      !run.endedAt ||
      run.contextSnapshotId !== turn.id ||
      turn.conversationId !== input.conversationId ||
      turn.agentId !== run.agentId
    )
      throw new Error(
        "Only a completed conversation response with its original input can be published",
      );
    const path = `.work/notes/${id}.md`;
    const value = {
      ref: { kind: "note" as const, id },
      title: projectNoteTitle(body),
      format: "markdown" as const,
      body,
      path,
    };
    const generated: ContentVersion = { ...value, revision: await contentRevision(value) };
    const result: ConversationResult = {
      version: 1,
      id,
      conversationId: input.conversationId,
      runId: run.id,
      nativeTurnIds: [
        ...new Set(events.flatMap((e) => (e.kind === "turn" && e.turnId ? [e.turnId] : []))),
      ],
      agentId: run.agentId,
      inputSnapshotId: turn.id,
      sources: turn.sources.map((source) => ({ ref: source.ref, revision: source.revision })),
      ref: value.ref,
      generatedRevision: generated.revision,
      createdAt: run.endedAt,
    };
    const planPath = `result-plans/${id}.json`;
    const priorPlan = await this.plans.read(planPath);
    const before = await this.content.read(path);
    if (!priorPlan && before !== null && before !== body)
      throw new Error("RESULT_CONTENT_CONFLICT");
    const plan = JSON.stringify(result);
    if ((await this.plans.create(planPath, plan)) !== plan)
      throw new Error("RESULT_SOURCE_CHANGED");
    await this.versions.preserve(generated);
    // Create-only linking survives two Host processes. A retry never replaces a later human edit.
    await this.records.create(path, body);
    const saved = await this.records.create(metadataPath, plan);
    if (saved !== plan) throw new Error("RESULT_SOURCE_CHANGED");
    return this.view(await this.decode(saved, id));
  }
}
