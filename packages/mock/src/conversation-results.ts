import {
  contentRevision,
  conversationResultId,
  projectNoteTitle,
  type ContentVersion,
  type ConversationResult,
  type ConversationResultView,
  type Host,
  type PublishConversationResultInput,
} from "@align/contracts";
import type { MockContentVersions } from "./content-versions.js";

export class MockConversationResults {
  private results = new Map<string, ConversationResult>();
  private pending: Promise<unknown> = Promise.resolve();
  constructor(
    private host: Host,
    private versions: MockContentVersions,
    private changed: () => void,
  ) {}
  private async scope(root: string) {
    if ((await this.host.project())?.repoRoot !== root)
      throw new Error("Result belongs to another project");
    return `${root}\0`;
  }
  private async view(result: ConversationResult, root: string): Promise<ConversationResultView> {
    return {
      result: structuredClone(result),
      generated: await this.versions.read(result.ref, root, result.generatedRevision),
      current:
        (await this.host.readProjectContent!(`.work/notes/${result.ref.id}.md`, root)) === null
          ? null
          : await this.versions.read(result.ref, root),
    };
  }
  list = async (id: string | null, root: string): Promise<readonly ConversationResultView[]> => {
    const scope = await this.scope(root);
    return Promise.all(
      [...this.results]
        .filter(([key, r]) => key.startsWith(scope) && (id === null || r.conversationId === id))
        .map(([, r]) => this.view(r, root)),
    );
  };
  publish = (
    input: PublishConversationResultInput,
    root: string,
  ): Promise<ConversationResultView> => {
    const next = this.pending.then(async () => {
      const scope = await this.scope(root),
        id = await conversationResultId(input);
      const previous = this.results.get(scope + id);
      if (previous) return this.view(previous, root);
      const run = (await this.host.runs()).find((r) => r.id === input.runId);
      if (
        run?.outcome !== "done" ||
        run.conversationId !== input.conversationId ||
        !run.summary?.trim() ||
        !run.endedAt
      )
        throw new Error("Only a completed conversation result can be published");
      const turn = await this.host.conversationTurnInput!(run.id, root);
      const events = await this.host.conversationTimeline!(input.conversationId, root);
      const value = {
        ref: { kind: "note" as const, id },
        title: projectNoteTitle(run.summary),
        format: "markdown" as const,
        body: run.summary,
        path: `.work/notes/${id}.md`,
      };
      const generated: ContentVersion = { ...value, revision: await contentRevision(value) };
      await this.versions.preserve(generated, root);
      await this.host.writeProjectContent!(value.path, value.body, root, null);
      const result: ConversationResult = {
        version: 1,
        id,
        conversationId: input.conversationId,
        runId: run.id,
        agentId: run.agentId,
        inputSnapshotId: turn.id,
        nativeTurnIds: [
          ...new Set(
            events.flatMap((e) =>
              e.runId === run.id && e.kind === "turn" && e.turnId ? [e.turnId] : [],
            ),
          ),
        ],
        sources: turn.sources.map((s) => ({ ref: s.ref, revision: s.revision })),
        ref: value.ref,
        generatedRevision: generated.revision,
        createdAt: run.endedAt,
      };
      this.results.set(scope + id, result);
      this.changed();
      return this.view(result, root);
    });
    this.pending = next.catch(() => undefined);
    return next;
  };
}
