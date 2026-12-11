import { hostText, type GlobalMemoryItem } from "@align/contracts";

import {
  CommandError,
  defineCommand,
  list,
  optionalStr,
  required,
  type Command,
} from "../registry.js";

function normalizeTag(value: string): string {
  return value.trim().replace(/^#+/, "").toLowerCase();
}

function matchesChannel(item: GlobalMemoryItem, channel: string): boolean {
  const needle = normalizeTag(channel);
  if (!needle) return true;
  const raw = item.channelTag?.trim() ?? "";
  if (!raw) return false;
  const tags = raw
    .split(/[,，\s]+/)
    .map(normalizeTag)
    .filter(Boolean);
  return tags.some((tag) => tag === needle || tag.includes(needle));
}

function matchesQuery(item: GlobalMemoryItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = `${item.title}\n${item.body}\n${item.channelTag ?? ""}`.toLowerCase();
  return haystack.includes(needle);
}

const memoryList = defineCommand({
  name: "memory.list",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    if (!ctx.deps.host.globalMemories) {
      throw new CommandError("unsupported", text.errors.unsupportedHere, text.hints.unknownCommand);
    }
    const channel = optionalStr(args.channel);
    const query = optionalStr(args.query);
    const all = await ctx.deps.host.globalMemories(ctx.project?.id);
    const memories = all.filter(
      (item) =>
        (!channel || matchesChannel(item, channel)) && (!query || matchesQuery(item, query)),
    );
    return { memories };
  },
});

const memorySave = defineCommand({
  name: "memory.save",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    if (!ctx.deps.host.saveGlobalMemory) {
      throw new CommandError("unsupported", text.errors.unsupportedHere, text.hints.unknownCommand);
    }
    const title = required(text, memorySave.descriptor, args, "title");
    const content = required(text, memorySave.descriptor, args, "content");
    const tags = list(args.tags)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const channelTag = tags.length ? [...new Set(tags)].join(",") : undefined;
    const memory = await ctx.deps.host.saveGlobalMemory({
      title,
      body: content,
      ...(channelTag ? { channelTag } : {}),
      ...(ctx.project?.id ? { projectId: ctx.project.id } : {}),
    });
    return { memory };
  },
});

export const memoryCommands: readonly Command[] = [memoryList, memorySave];
