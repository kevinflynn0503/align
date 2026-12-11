/** Reading preferences live beside the window's tabs, scoped to their repository. */
class ReadingValues extends Map<string, unknown> {
  constructor(
    entries: [string, unknown][],
    readonly changed: () => void,
  ) {
    super();
    for (const [key, value] of entries) super.set(key, value);
  }
  override set(key: string, value: unknown) {
    super.set(key, value);
    this.changed();
    return this;
  }
}

const isPair = (entry: unknown): entry is [string, unknown] =>
  Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string";

/** A small cache, never a second owner of document bodies or project records. */
export class ViewMemory extends Map<string, Map<string, unknown>> {
  readonly #key: string | null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(repoRoot: string | undefined) {
    super();
    this.#key = repoRoot ? `align.reading:${repoRoot}` : null;
    if (!this.#key) return;
    try {
      const raw = localStorage.getItem(this.#key);
      const tabs: unknown = raw ? JSON.parse(raw) : null;
      if (!Array.isArray(tabs)) return;
      for (const entry of tabs) {
        if (!isPair(entry) || !Array.isArray(entry[1])) continue;
        const values = entry[1].filter(isPair).map(([name, stored]) => {
          if (!stored || typeof stored !== "object") return [name, undefined] as [string, unknown];
          const record = stored as { value?: unknown; set?: unknown };
          return [
            name,
            record.set === true && Array.isArray(record.value)
              ? new Set(record.value)
              : record.value,
          ] as [string, unknown];
        });
        super.set(entry[0], new ReadingValues(values, this.#changed));
      }
    } catch {
      // Unavailable or damaged browser storage leaves this session fully usable.
    }
  }

  readonly #changed = () => {
    if (this.#timer || !this.#key) return;
    this.#timer = setTimeout(() => this.flush(), 150);
  };

  override set(key: string, value: Map<string, unknown>) {
    super.set(key, new ReadingValues([...value], this.#changed));
    this.#changed();
    return this;
  }

  override delete(key: string) {
    const removed = super.delete(key);
    if (removed) this.#changed();
    return removed;
  }

  flush = () => {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = undefined;
    if (!this.#key) return;
    try {
      const tabs = [...this].map(([id, values]) => [
        id,
        [...values]
          // A restart restores reading position, never a stale bulk-edit selection.
          .filter(([key]) => !key.endsWith(":grid.selection"))
          .map(([key, value]) => [
            key,
            value instanceof Set ? { set: true, value: [...value] } : { value },
          ]),
      ]);
      localStorage.setItem(this.#key, JSON.stringify(tabs));
    } catch {
      // Quota or private-mode failures do not break in-memory navigation.
    }
  };
}
