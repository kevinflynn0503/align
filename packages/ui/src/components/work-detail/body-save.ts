import { useEffect, useMemo, useSyncExternalStore } from "react";

interface BodyIO {
  save(text: string): Promise<boolean>;
  latest(): string | undefined;
}
interface Snapshot {
  text: string;
  state: "clean" | "dirty" | "saving";
  conflict: string | null;
  failed: boolean;
}
// A failed or conflicting draft survives closing its detail. Each project owns its copy.
const sessions = new Map<string, BodySession>();

class BodySession {
  snapshot: Snapshot;
  private base: string;
  private observed: string;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active: Promise<void> | null = null;
  private writing: string | null = null;
  private ready = false;
  private revision = 0;

  constructor(
    readonly key: string,
    value: string,
    public io: BodyIO,
  ) {
    this.base = value;
    this.observed = value;
    this.snapshot = { text: value, state: "clean", conflict: null, failed: false };
  }
  subscribe = (listener: () => void) => {
    sessions.set(this.key, this);
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private update(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
    if (!this.listeners.size && this.snapshot.state === "clean" && !this.active)
      sessions.delete(this.key);
  }
  observe = (text: string) => {
    if (text === this.observed) return;
    this.observed = text;
    if (text === this.base) return;
    if (text === this.writing) {
      this.base = text;
      return;
    }
    if (this.snapshot.state !== "clean" && text !== this.snapshot.text) {
      clearTimeout(this.timer);
      this.base = text;
      this.update({ conflict: text, state: "dirty" });
      return;
    }
    this.base = text;
    if (this.snapshot.state === "clean") this.update({ text });
  };
  schedule = (text: string) => {
    clearTimeout(this.timer);
    ++this.revision;
    this.ready = false;
    this.update({
      text,
      state: this.active || text !== this.base ? "dirty" : "clean",
      failed: false,
    });
    if (!this.snapshot.conflict) this.timer = setTimeout(this.saveNow, 800);
  };
  saveNow = (text?: string) => {
    clearTimeout(this.timer);
    if (text !== undefined && text !== this.snapshot.text) this.schedule(text);
    clearTimeout(this.timer);
    this.ready = true;
    this.flush();
  };
  private flush = () => {
    if (this.active || !this.ready || this.snapshot.conflict !== null) return;
    const stored = this.io.latest();
    if (stored !== undefined) this.observe(stored);
    if (this.snapshot.conflict !== null) return;
    const text = this.snapshot.text;
    this.ready = false;
    if (text === this.base) {
      this.update({ state: "clean", failed: false });
      return;
    }
    const revision = this.revision;
    this.writing = text;
    this.update({ state: "saving", failed: false });
    // Capture the project's functions for this request, even if another detail mounts meanwhile.
    const io = this.io;
    this.active = (async () => {
      let ok = false;
      try {
        ok = await io.save(text);
      } catch {
        /* The draft remains retryable below. */
      }
      if (ok) {
        this.base = text;
        this.update({
          state: revision === this.revision && this.snapshot.conflict === null ? "clean" : "dirty",
        });
      } else this.update({ state: "dirty", failed: true });
    })().finally(() => {
      this.active = null;
      this.writing = null;
      if (!this.snapshot.failed) this.flush();
      this.update({});
    });
  };
  reload = async () => {
    clearTimeout(this.timer);
    this.ready = false;
    const revision = ++this.revision;
    await this.active;
    if (revision !== this.revision) return;
    const text = this.io.latest() ?? this.snapshot.conflict ?? this.base;
    this.base = text;
    this.update({ text, state: "clean", conflict: null, failed: false });
  };
  keepLocal = () => {
    this.base = this.io.latest() ?? this.base;
    this.update({ conflict: null, failed: false });
    this.saveNow();
  };
  leave = () => {
    clearTimeout(this.timer);
    if (this.snapshot.state !== "clean" && !this.snapshot.failed && this.snapshot.conflict === null)
      this.saveNow();
    if (!this.active && this.snapshot.state === "clean") sessions.delete(this.key);
  };
}

/** Stable lifetime, current store reads and serialized writes protect drafts from unrelated renders. */
export function useBodySave(key: string, value: string, io: BodyIO) {
  // A new key starts a new draft; later values and callbacks update that existing session.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const session = useMemo(() => sessions.get(key) ?? new BodySession(key, value, io), [key]);
  session.io = io;
  const snapshot = useSyncExternalStore(
    session.subscribe,
    () => session.snapshot,
    () => session.snapshot,
  );
  useEffect(() => session.observe(value), [session, value]);
  useEffect(() => () => session.leave(), [session]);
  return {
    ...snapshot,
    schedule: session.schedule,
    saveNow: session.saveNow,
    reload: session.reload,
    keepLocal: session.keepLocal,
  };
}
