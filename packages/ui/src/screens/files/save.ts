import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { useStore } from "../../store.js";

export type SaveState = "clean" | "dirty" | "saving" | "saved";
interface Snapshot {
  state: SaveState;
  workingCopy: string | null;
  conflict: boolean;
  externalUpdated: boolean;
  error: string | null;
}
export interface FileSave extends Snapshot {
  schedule(text: string): void;
  saveNow(text?: string): void;
  observe(content: string): void;
  reload(): Promise<void>;
  keepLocal(): void;
}
interface Pending {
  text: string;
  revision: number;
  ready: boolean;
}
const DEBOUNCE = 800;
const RECENT = 60_000;
// Failed/conflicting drafts outlive a file-pane switch, without writing another copy to disk.
const sessions = new Map<string, SaveSession>();

class SaveSession {
  snapshot: Snapshot = {
    state: "clean",
    workingCopy: null,
    conflict: false,
    externalUpdated: false,
    error: null,
  };
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private recent: ReturnType<typeof setTimeout> | undefined;
  private revision = 0;
  private disk: string | null = null;
  private dirty = false;
  private pending: Pending | null = null;
  private active: Promise<void> | null = null;
  private writingText: string | null = null;
  constructor(
    readonly key: string,
    readonly path: string,
    public write: (path: string, text: string, expectedContent?: string) => Promise<void>,
    public read: (path: string) => Promise<string>,
  ) {}

  subscribe = (listener: () => void) => {
    sessions.set(this.key, this);
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private update(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
    if (!this.listeners.size && !this.dirty && !this.active) sessions.delete(this.key);
  }
  private queue(text: string, ready: boolean) {
    clearTimeout(this.timer);
    clearTimeout(this.recent);
    this.pending = { text, revision: ++this.revision, ready };
    this.dirty = true;
    this.update({ workingCopy: text, state: "dirty", error: null, externalUpdated: false });
    if (ready) this.flush();
    else
      this.timer = setTimeout(() => {
        if (this.pending) this.pending.ready = true;
        this.flush();
      }, DEBOUNCE);
  }
  schedule = (text: string) => this.queue(text, false);
  saveNow = (text?: string) => {
    const next = text ?? this.snapshot.workingCopy;
    if (next !== null && next !== undefined) this.queue(next, true);
  };
  observe = (content: string) => {
    if (content === this.disk) return;
    const previous = this.disk;
    if (content === this.writingText) {
      this.disk = content;
      return;
    }
    if (this.dirty && content !== this.snapshot.workingCopy && previous !== null) {
      clearTimeout(this.timer);
      this.disk = content;
      this.update({ conflict: true, state: "dirty" });
      return;
    }
    this.disk = content;
    if (!this.dirty) this.update({ workingCopy: content, externalUpdated: previous !== null });
  };
  private flush = () => {
    if (this.active || !this.pending?.ready || this.snapshot.conflict) return;
    const job = this.pending;
    this.pending = null;
    this.writingText = job.text;
    this.update({ state: "saving", error: null });
    this.active = this.persist(job).finally(() => {
      this.active = null;
      this.writingText = null;
      this.flush();
      this.update({});
    });
  };
  private async persist(job: Pending) {
    // `disk` is the last bytes this editor saw on the file. Handing them over
    // is what lets the Host refuse a competing edit: the read-back below cannot
    // see the loss, because it reads back the bytes we just wrote.
    const expected = this.disk ?? undefined;
    try {
      await this.write(this.path, job.text, expected);
      const actual = await this.read(this.path);
      this.observe(actual);
      if (actual !== job.text) {
        this.dirty = true;
        this.update({ conflict: true, state: "dirty" });
      } else if (job.revision === this.revision && !this.snapshot.conflict) {
        this.dirty = false;
        this.update({ state: "saved", workingCopy: job.text });
        this.recent = setTimeout(() => this.update({ state: "clean" }), RECENT);
      }
    } catch (error) {
      this.dirty = true;
      if (!this.pending) this.pending = { ...job, ready: false };
      const conflict = error instanceof Error && error.message.includes("FILE_CONTENT_CONFLICT");
      if (conflict) {
        // Somebody else owns the file now. Show the draft against their bytes
        // instead of retrying over them; `keepLocal` is the deliberate override.
        this.pending = null;
        this.disk = await this.read(this.path).catch(() => this.disk);
        this.update({ conflict: true, state: "dirty", error: null });
        return;
      }
      this.update({
        state: "dirty",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  reload = async () => {
    clearTimeout(this.timer);
    clearTimeout(this.recent);
    this.pending = null;
    const revision = ++this.revision;
    try {
      await this.active;
      const actual = await this.read(this.path);
      if (revision !== this.revision) return; // typing while reading still owns the draft
      // An in-flight failure may have restored its old job while reload awaited it.
      this.pending = null;
      this.disk = actual;
      this.dirty = false;
      this.update({
        workingCopy: actual,
        conflict: false,
        error: null,
        state: "clean",
        externalUpdated: true,
      });
    } catch (error) {
      this.update({ error: error instanceof Error ? error.message : String(error) });
    }
  };
  keepLocal = () => {
    this.update({ conflict: false });
    this.saveNow();
  };
  leave = () => {
    clearTimeout(this.timer);
    clearTimeout(this.recent);
    if (this.pending && !this.snapshot.conflict && !this.snapshot.error) {
      this.pending.ready = true;
      this.flush();
    }
    if (!this.dirty && !this.active) sessions.delete(this.key);
  };
}

/** Serial writes and a retained working copy keep old receipts away from the editor. */
export function useFileSave(path: string): FileSave {
  const s = useStore();
  const key = `${s.project?.repoRoot ?? ""}\n${path}`;
  const io = useRef({ write: s.writeFile, read: s.readFile });
  io.current = { write: s.writeFile, read: s.readFile };
  const session = useMemo(
    () => sessions.get(key) ?? new SaveSession(key, path, io.current.write, io.current.read),
    [key, path],
  );
  session.write = s.writeFile;
  session.read = s.readFile;
  const snapshot = useSyncExternalStore(
    session.subscribe,
    () => session.snapshot,
    () => session.snapshot,
  );
  useEffect(() => () => session.leave(), [session]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      const current = session.snapshot;
      if (
        current.state === "dirty" ||
        current.state === "saving" ||
        current.error ||
        current.conflict
      ) {
        if (current.state === "dirty" && !current.error && !current.conflict) session.saveNow();
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [session]);
  return {
    ...snapshot,
    schedule: session.schedule,
    saveNow: session.saveNow,
    observe: session.observe,
    reload: session.reload,
    keepLocal: session.keepLocal,
  };
}
