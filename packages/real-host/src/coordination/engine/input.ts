import type { Area, ChannelPin, GlobalMemoryItem, Project, Task } from "@align/contracts";
import { areaChain } from "@align/contracts";

import type { ContextReader } from "./deps.js";

const MAX_INJECTED_MEMORIES = 8;
const MAX_MEMORY_BODY_CHARS = 360;

export interface InjectedMemory {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly channelTag?: string;
}

/**
 * The input pack a dispatch hands the Agent (coordination.md §2), read from
 * `.work` through the narrow deps: the node chain root-first with each node's
 * goal and the type / state labels the project definition gives it, and the
 * documents those nodes register. Nothing here knows where `.work` keeps any
 * of it — nodes come from `areas()`, labels from `project().workTypes`, text
 * from the `ContextReader`.
 */

/** One node of the chain as the prompt shows it. */
export interface NodeFact {
  readonly title: string;
  readonly summary: string;
  readonly type?: string;
  readonly state?: string;
}

export interface DispatchInput {
  /** Root → leaf; the leaf is the task's own node. */
  readonly chain: readonly Area[];
  readonly nodes: readonly NodeFact[];
  /** The task's own type and state labels, when its definition has them. */
  readonly task: { readonly type?: string; readonly state?: string };
  /** Registered documents actually read, root-first. */
  readonly context: readonly { path: string; content: string }[];
  /** Registered documents that are no longer files in the repository. */
  readonly skipped: readonly string[];
  /** Relevant global & channel-tagged memories automatically matched for this dispatch (max 8). */
  readonly memories: readonly InjectedMemory[];
}

/**
 * Documents registered on a node chain, root-first. A document registered on
 * more than one node keeps its most specific (leaf-most) place.
 */
export function registeredDocs(chain: readonly Area[]): string[] {
  const out: string[] = [];
  for (const doc of chain.flatMap((area) => area.docs)) {
    const seen = out.indexOf(doc);
    if (seen >= 0) out.splice(seen, 1);
    out.push(doc);
  }
  return out;
}

/**
 * The words the project definition uses for a node's type and state; the raw
 * ids when the definition does not know them, nothing when the node has none.
 */
export function workLabels(
  project: Project,
  node: { readonly workType?: string; readonly workState?: string },
): { type?: string; state?: string } {
  const definition = project.workTypes?.find((type) => type.id === node.workType);
  return {
    ...(node.workType ? { type: definition?.label ?? node.workType } : {}),
    ...(node.workState ? { state: definition?.stateLabels[node.workState] ?? node.workState } : {}),
  };
}

function normalizeTag(value: string): string {
  return value.trim().replace(/^#+/, "").toLowerCase();
}

function compactText(value: string, maxChars: number): string {
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxChars) return collapsed;
  return `${collapsed.slice(0, Math.max(0, maxChars - 1))}…`;
}

export function selectRelevantMemories(
  items: readonly GlobalMemoryItem[],
  chain: readonly Area[],
  areaId: string,
): InjectedMemory[] {
  if (!items.length) return [];
  const channelKeys = new Set<string>();
  if (areaId.trim()) channelKeys.add(normalizeTag(areaId));
  for (const area of chain) {
    if (area.id.trim()) channelKeys.add(normalizeTag(area.id));
    if (area.title.trim()) channelKeys.add(normalizeTag(area.title));
  }
  const scored: { item: GlobalMemoryItem; specific: boolean }[] = [];
  for (const item of items) {
    const title = item.title.trim();
    const body = item.body.trim();
    if (!title && !body) continue;
    const rawTag = item.channelTag?.trim() ?? "";
    if (!rawTag) {
      scored.push({ item, specific: false });
      continue;
    }
    const tags = rawTag
      .split(/[,，\s]+/)
      .map(normalizeTag)
      .filter(Boolean);
    if (tags.some((tag) => channelKeys.has(tag))) {
      scored.push({ item, specific: true });
    }
  }
  scored.sort((a, b) => {
    if (a.specific !== b.specific) return a.specific ? -1 : 1;
    return (b.item.updatedAt ?? "").localeCompare(a.item.updatedAt ?? "");
  });
  return scored.slice(0, MAX_INJECTED_MEMORIES).map(({ item }) => ({
    id: item.id,
    title: item.title.trim(),
    body: compactText(item.body, MAX_MEMORY_BODY_CHARS),
    ...(item.channelTag?.trim() ? { channelTag: item.channelTag.trim() } : {}),
  }));
}

export async function readDispatchInput(
  deps: {
    readonly context: ContextReader;
    readonly areas: () => Promise<readonly Area[]>;
    readonly channelPins?: (channelId?: string) => Promise<readonly ChannelPin[]>;
    readonly globalMemories?: (projectId?: string) => Promise<readonly GlobalMemoryItem[]>;
    readonly project: () => Project;
  },
  task: Task,
): Promise<DispatchInput> {
  const project = deps.project();
  const chain = areaChain(await deps.areas(), task.areaId);
  const docs = registeredDocs(chain);
  const autoInjectPinnedDocs = [...chain]
    .reverse()
    .find((area) => area.policy?.autoInjectPinnedDocs !== undefined)?.policy?.autoInjectPinnedDocs;
  if (autoInjectPinnedDocs !== false && deps.channelPins) {
    const chainIds = new Set(chain.map((area) => area.id));
    const pins = await deps.channelPins().catch(() => []);
    for (const pin of pins) {
      if (pin.kind !== "doc" || !chainIds.has(pin.channelId)) continue;
      const target = pin.target.trim();
      if (!target || docs.includes(target)) continue;
      docs.push(target);
    }
  }
  const adopted = (await deps.context.adoptedContext?.([...chain.map((a) => a.id), task.id])) ?? [];
  const replaced = new Set(adopted.flatMap((v) => (v.replacePath ? [v.replacePath] : [])));
  const currentDocs = docs.filter((path) => !replaced.has(path));
  const rawMemories = deps.globalMemories
    ? await deps.globalMemories(project.id).catch(() => [])
    : [];
  const memories = selectRelevantMemories(rawMemories, chain, task.areaId);
  return {
    chain,
    nodes: chain.map((area) => ({
      title: area.title,
      summary: area.summary,
      ...workLabels(project, area),
    })),
    task: workLabels(project, task),
    context: [
      ...(await deps.context.readContext(currentDocs)),
      ...adopted.map(({ path, content }) => ({ path, content })),
    ],
    skipped: await deps.context.missing(currentDocs),
    memories,
  };
}
