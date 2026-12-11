import {
  conversationPath,
  parseConversation,
  runtimeIdOf,
  type ConversationInput,
  type ConversationSendInput,
  type ConversationTurnInput,
  type ConversationView,
  type Host,
  type Run,
  type TurnOptions,
} from "@align/contracts";

const digest = async (raw: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** Real persistence semantics over mock files; only the injected run starter simulates a reply. */
export class MockConversations {
  private inputs = new Map<string, ConversationTurnInput>();
  private pending: Promise<unknown> = Promise.resolve();
  constructor(
    private host: Host,
    private paths: (root: string) => Promise<string[]>,
    private start: (input: ConversationTurnInput, options?: TurnOptions) => Run,
  ) {}
  private async scope(root: string) {
    if (!root || (await this.host.project())?.repoRoot !== root)
      throw new Error("The question belongs to a different project");
  }
  private async read(id: string, root: string): Promise<ConversationView | null> {
    const raw = await this.host.readProjectContent!(conversationPath(id), root);
    return raw === null
      ? null
      : { conversation: parseConversation(raw), revision: await digest(raw) };
  }
  list = async (root: string) => {
    await this.scope(root);
    const items = await Promise.all(
      (await this.paths(root)).map((path) => this.read(path.split("/").at(-1)!.slice(0, -5), root)),
    );
    return items
      .filter((v): v is ConversationView => v !== null)
      .sort((a, b) => b.conversation.updatedAt.localeCompare(a.conversation.updatedAt));
  };
  save = async (input: ConversationInput, revision: string | null, root: string) => {
    await this.scope(root);
    const raw = await this.host.readProjectContent!(conversationPath(input.id), root);
    if ((raw === null ? null : await digest(raw)) !== revision)
      throw new Error("CONVERSATION_CONFLICT");
    const old = raw === null ? null : parseConversation(raw);
    const at = new Date().toISOString();
    const content =
      JSON.stringify(
        { ...old, ...input, version: 1, createdAt: old?.createdAt ?? at, updatedAt: at },
        null,
        2,
      ) + "\n";
    parseConversation(content);
    await this.host.writeProjectContent!(conversationPath(input.id), content, root, raw);
    return (await this.read(input.id, root))!;
  };
  archive = async (id: string, archived: boolean, root: string) => {
    await this.scope(root);
    const view = await this.read(id, root);
    if (!view) throw new Error("Question is unavailable");
    if (
      archived &&
      (await this.host.runs()).some(
        (run) =>
          run.conversationId === id &&
          (run.outcome === "running" || run.outcome === "waiting_human"),
      )
    )
      throw new Error("CONVERSATION_RUN_LIVE");
    if ((view.conversation.archived ?? false) === archived) return view;
    return this.save({ ...view.conversation, archived } as ConversationInput, view.revision, root);
  };
  send = (input: ConversationSendInput, root: string): Promise<Run> => {
    const next = this.pending.then(async () => {
      await this.scope(root);
      const key = `${root}\0${input.requestId}`;
      let snapshot = this.inputs.get(key);
      if (
        snapshot &&
        (snapshot.conversationId !== input.id ||
          snapshot.text !== input.text ||
          snapshot.questionRevision !== input.expectedRevision)
      )
        throw new Error("CONVERSATION_REQUEST_CONFLICT");
      const duplicate = (await this.host.runs()).find(
        (r) => r.contextSnapshotId === input.requestId,
      );
      if (snapshot && duplicate) return duplicate;
      const view = await this.read(input.id, root);
      if (!view || (!snapshot && view.revision !== input.expectedRevision))
        throw new Error("CONVERSATION_CONFLICT");
      if (!snapshot) {
        if (!view.conversation.agentId) throw new Error("请先为这个问题选择一个可用的 Agent。");
        const sources = await Promise.all(
          view.conversation.sources.map(async (s) => {
            if (s.revision) return this.host.readContentVersion!(s.ref, root, s.revision);
            const version = await this.host.readContentVersion!(s.ref, root);
            return this.host.captureContentVersion!(s.ref, version.revision, root);
          }),
        );
        snapshot = {
          id: input.requestId,
          conversationId: input.id,
          agentId: view.conversation.agentId,
          text: input.text,
          sources,
          createdAt: new Date().toISOString(),
          questionRevision: view.revision,
        };
        this.inputs.set(key, snapshot);
      }
      await this.scope(root);
      const agent = (await this.host.agents()).find((entry) => entry.id === snapshot!.agentId);
      const runtime =
        agent && (await this.host.runtimes()).find((entry) => entry.id === runtimeIdOf(agent));
      const acceptsImages = runtime?.supportsImages === true;
      if (snapshot.sources.some((source) => source.format === "image") && !acceptsImages)
        throw new Error("所选 Agent 的当前 CLI 尚未验证图片输入；图片仍保留在问题中供人工查看。");
      return this.start(snapshot, input.options);
    });
    this.pending = next.catch(() => undefined);
    return next;
  };
  timeline = async (id: string, root: string) => {
    await this.scope(root);
    const events = [];
    for (const run of (await this.host.runs()).filter((r) => r.conversationId === id)) {
      if (run.outcome === "running" || run.outcome === "waiting_human") continue;
      for await (const event of this.host.runStream(run.id))
        events.push({ ...event, runId: run.id });
    }
    return events;
  };
  turnInput = async (id: string, root: string) => {
    await this.scope(root);
    const run = (await this.host.runs()).find((r) => r.id === id);
    const input = this.inputs.get(`${root}\0${run?.contextSnapshotId}`);
    if (!input) throw new Error("Question input is unavailable");
    return structuredClone(input);
  };
}
