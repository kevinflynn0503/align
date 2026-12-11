import type { ConversationInput, ConversationView } from "@align/contracts";

export interface ConversationPersistence {
  save(input: ConversationInput, revision: string): Promise<ConversationView>;
  read(): Promise<ConversationView>;
}
export interface ConversationEditorState {
  input: ConversationInput | null;
  saving: boolean;
  dirty: boolean;
  conflict: boolean;
  error: string | null;
}
export const conversationInput = (v: ConversationInput): ConversationInput => ({
  id: v.id,
  title: v.title,
  draft: v.draft,
  agentId: v.agentId,
  workId: v.workId,
  sources: v.sources,
});
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A retained typed draft with CAS/readback. Late responses cannot replace new typing. */
export class ConversationSession {
  private base: ConversationView | null = null;
  private state: ConversationEditorState = {
    input: null,
    saving: false,
    dirty: false,
    conflict: false,
    error: null,
  };
  private listeners = new Set<() => void>();
  private pending: Promise<ConversationView> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private edits = 0;
  constructor(private persistence: ConversationPersistence) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.state;
  private publish(patch: Partial<ConversationEditorState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
  observe = (view: ConversationView) => {
    if (view.revision === this.base?.revision || this.pending) return;
    if (this.state.dirty && !equal(this.state.input, conversationInput(view.conversation))) {
      this.publish({ conflict: true });
      return;
    }
    this.base = view;
    this.publish({
      input: conversationInput(view.conversation),
      dirty: false,
      conflict: false,
      error: null,
    });
  };
  change = (patch: Partial<ConversationInput>) => {
    if (!this.state.input) return;
    this.edits++;
    const input = { ...this.state.input, ...patch, id: this.state.input.id };
    this.publish({
      input,
      dirty: !equal(input, this.base && conversationInput(this.base.conversation)),
      error: null,
    });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flush().catch(() => undefined);
    }, 500);
  };
  flush = (): Promise<ConversationView> => {
    clearTimeout(this.timer);
    if (this.pending) return this.pending;
    if (!this.base || !this.state.input)
      return Promise.reject(new Error("Question has not loaded"));
    if (this.state.conflict) return Promise.reject(new Error("CONVERSATION_CONFLICT"));
    if (!this.state.dirty) return Promise.resolve(this.base);
    const job = async () => {
      this.publish({ saving: true, error: null });
      try {
        while (this.state.dirty) {
          const generation = this.edits;
          const input = this.state.input!;
          const receipt = await this.persistence.save(input, this.base!.revision);
          const readback = await this.persistence.read();
          if (readback.revision !== receipt.revision)
            throw new Error("CONVERSATION_READBACK_CONFLICT");
          this.base = readback;
          if (generation === this.edits)
            this.publish({ input: conversationInput(readback.conversation), dirty: false });
        }
        return this.base!;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.publish({ conflict: /CONFLICT/.test(message), error: message });
        throw error;
      } finally {
        this.publish({ saving: false });
      }
    };
    this.pending = job().finally(() => {
      this.pending = null;
    });
    return this.pending;
  };
  reload = async () => {
    clearTimeout(this.timer);
    const generation = this.edits;
    await this.pending?.catch(() => undefined);
    const view = await this.persistence.read();
    if (generation !== this.edits) return;
    this.base = view;
    this.publish({
      input: conversationInput(view.conversation),
      dirty: false,
      conflict: false,
      error: null,
    });
  };
  keepLocal = async () => {
    await this.pending?.catch(() => undefined);
    const before = this.base && conversationInput(this.base.conversation);
    const fresh = await this.persistence.read();
    const edited = Object.fromEntries(
      Object.entries(this.state.input!).filter(
        ([key, value]) => !equal(before?.[key as keyof ConversationInput], value),
      ),
    );
    this.base = fresh;
    this.publish({
      input: { ...conversationInput(fresh.conversation), ...edited },
      conflict: false,
      error: null,
      dirty: true,
    });
    return this.flush();
  };
  leave = () => {
    clearTimeout(this.timer);
    if (!this.state.error && !this.state.conflict) void this.flush().catch(() => undefined);
  };
}
