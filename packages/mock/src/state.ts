import type {
  Agent,
  Annotation,
  Area,
  BoardClaim,
  BoardEntry,
  Change,
  ChannelPin,
  Collection,
  ContextResource,
  GlobalMemoryItem,
  InboxItem,
  PersonalAppView,
  Project,
  Review,
  Run,
  TimelineEvent,
  RuntimeInfo,
  Table,
  Task,
  Workspace,
} from "@align/contracts";
import { defaultTables } from "@align/contracts";

import { seedRuntimes } from "./runtimes.js";
import { workTable } from "./work-types.js";

/**
 * One recorded coordinator write (32 §8.2). `files` is what a person is told
 * would be restored; `undo` is how the mock actually puts its objects back.
 */
export interface MockChange {
  readonly id: string;
  readonly at: string;
  readonly runId: string;
  readonly kind: "task.create" | "task.update" | "task.dispatch" | "area.create";
  readonly files: readonly { path: string; before: string | null; after: string | null }[];
  readonly undo: () => void;
}

export interface MockState {
  project: Project | null;
  areas: Map<string, Area>;
  tasks: Map<string, Task>;
  agents: Map<string, Agent>;
  runs: Map<string, Run>;
  workspaces: Map<string, Workspace>;
  inbox: Map<string, InboxItem>;
  reviews: Map<string, Review>;
  tables: Map<string, Table>;
  annotations: Map<string, Annotation>;
  events: Map<string, TimelineEvent[]>;
  executionInputs: Map<string, string>;
  files: Map<string, string>;
  /** Free canvases registered under `.work/canvas/`, keyed by path; their drawing lives in `files`. */
  canvases: Map<string, ContextResource>;
  /** Ids of context registrations the person dropped; the files stay in `files`. */
  unregisteredContext: Set<string>;
  /** Undoable writes a coordinator's Run made, newest last. */
  changes: Map<string, MockChange>;
  /** Pinned docs, links, and apps on each channel's top bar. */
  channelPins: Map<string, ChannelPin>;
  /** User-global personal apps and their per-project channel bindings. */
  personalApps: Map<string, PersonalAppView>;
  appChannelBindings: Map<string, Map<string, string[]>>;
  /** Each personal app's private key/value storage (`storage.json` on a real Host). */
  appStorage: Map<string, Map<string, unknown>>;
  /** User-global and project-tagged memory items. */
  globalMemories: Map<string, GlobalMemoryItem>;
  /** The first visit to memories has happened (it leaves one example card, once). */
  starterMemorySeeded: boolean;
  /** Lightweight tree blackboard entries in ascending seq order. */
  boardEntries: BoardEntry[];
  /** Monotonic sequence counter for blackboard entries. */
  boardSeq: number;
  /** Active exclusive path claims on the blackboard, keyed by runId. */
  boardClaims: Map<string, BoardClaim>;
  /** Machine facts, not project facts: present whether or not a project is open. */
  runtimes: Map<string, RuntimeInfo>;
}

/** Empty except for the two default tables, which every project has, and the machine's runtimes. */
export function emptyState(): MockState {
  return {
    runtimes: new Map(seedRuntimes().map((r) => [r.id, r])),
    project: null,
    areas: new Map(),
    tasks: new Map(),
    agents: new Map(),
    runs: new Map(),
    workspaces: new Map(),
    inbox: new Map(),
    reviews: new Map(),
    tables: new Map(defaultTables().map((t) => [t.id, workTable(t)])),
    annotations: new Map(),
    events: new Map(),
    executionInputs: new Map(),
    files: new Map(),
    canvases: new Map(),
    unregisteredContext: new Set(),
    changes: new Map(),
    channelPins: new Map(),
    personalApps: new Map(),
    appChannelBindings: new Map(),
    appStorage: new Map(),
    globalMemories: new Map(),
    starterMemorySeeded: false,
    boardEntries: [],
    boardSeq: 0,
    boardClaims: new Map(),
  };
}

type Listener = (change: Change) => void;
type EventListener = (runId: string, event: TimelineEvent) => void;

/** Tiny change bus. `emit` is synchronous so tests can assert right after a command. */
export class Bus {
  readonly #listeners = new Set<Listener>();
  readonly #eventListeners = new Set<EventListener>();

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  onEvent(listener: EventListener): () => void {
    this.#eventListeners.add(listener);
    return () => this.#eventListeners.delete(listener);
  }

  emit(collection: Collection, ids?: readonly string[]): void {
    const change: Change = ids ? { collection, ids } : { collection };
    for (const listener of this.#listeners) listener(change);
  }

  emitEvent(runId: string, event: TimelineEvent): void {
    for (const listener of this.#eventListeners) listener(runId, event);
  }
}

let counter = 0;
export function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter.toString(36)}`;
}

export function now(): string {
  return new Date().toISOString();
}
