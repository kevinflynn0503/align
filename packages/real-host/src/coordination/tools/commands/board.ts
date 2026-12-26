import {
  commandUsage,
  hostText,
  type BoardEntryKind,
  type BoardPostInput,
  type BoardReadQuery,
  type BoardScopeType,
} from "@align/contracts";

import {
  CommandError,
  defineCommand,
  list,
  num,
  optionalStr,
  required,
  type Command,
  type CommandContext,
} from "../registry.js";

const SCOPE_TYPES = new Set<BoardScopeType>(["project", "channel", "task"]);
const ENTRY_KINDS = new Set<BoardEntryKind>([
  "progress",
  "decision",
  "blocker",
  "handoff",
  "digest",
]);

async function currentChannelId(ctx: CommandContext): Promise<string | undefined> {
  const run = ctx.runId ? ctx.deps.store.runs.get(ctx.runId) : undefined;
  if (run?.channelId) return run.channelId;
  if (ctx.taskId) {
    const tasks = await ctx.deps.host.tasks().catch(() => []);
    const task = tasks.find((t) => t.id === ctx.taskId);
    if (task?.areaId) return task.areaId;
  }
  return undefined;
}

function pathsOverlap(a: string, b: string): boolean {
  const norm = (value: string) =>
    value
      .trim()
      .replace(/^\.\/+/, "")
      .replace(/\/\*\*$/, "")
      .replace(/\/\*$/, "")
      .replace(/\/+$/, "");
  const left = norm(a);
  const right = norm(b);
  if (!left || !right) return false;
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

const boardPost = defineCommand({
  name: "board.post",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const summary = required(text, boardPost.descriptor, args, "summary");
    const rawKind = optionalStr(args.kind) ?? "progress";
    if (!ENTRY_KINDS.has(rawKind as BoardEntryKind)) {
      throw new CommandError(
        "bad_args",
        ctx.language === "en" ? `Invalid board kind: ${rawKind}` : `无效的黑板报类型：${rawKind}`,
        commandUsage(boardPost.descriptor),
      );
    }
    const rawScopeType = optionalStr(args.scopeType);
    if (rawScopeType && !SCOPE_TYPES.has(rawScopeType as BoardScopeType)) {
      throw new CommandError(
        "bad_args",
        ctx.language === "en"
          ? `Invalid board scopeType: ${rawScopeType}`
          : `无效的黑板报层级：${rawScopeType}`,
        commandUsage(boardPost.descriptor),
      );
    }
    const rawScopeId = optionalStr(args.scopeId);
    const channelId = await currentChannelId(ctx);
    let scopeType: BoardScopeType;
    let scopeId: string;
    if (rawScopeType) {
      scopeType = rawScopeType as BoardScopeType;
      if (rawScopeId) {
        scopeId = rawScopeId;
      } else if (scopeType === "project") {
        scopeId = ctx.project?.id ?? "root";
      } else if (scopeType === "channel") {
        if (!channelId) {
          throw new CommandError(
            "bad_args",
            text.errors.missingArgument("scopeId"),
            commandUsage(boardPost.descriptor),
          );
        }
        scopeId = channelId;
      } else {
        if (!ctx.taskId) {
          throw new CommandError(
            "bad_args",
            text.errors.missingArgument("scopeId"),
            commandUsage(boardPost.descriptor),
          );
        }
        scopeId = ctx.taskId;
      }
    } else if (rawScopeId) {
      scopeType = "channel";
      scopeId = rawScopeId;
    } else if (channelId) {
      scopeType = "channel";
      scopeId = channelId;
    } else {
      scopeType = "project";
      scopeId = ctx.project?.id ?? "root";
    }

    const refs = list(args.refs)
      .map((item) => item.trim())
      .filter(Boolean);
    const input: BoardPostInput = {
      scopeType,
      scopeId,
      kind: rawKind as BoardPostInput["kind"],
      summary,
      authorAgentId: ctx.agentId,
      authorRunId: ctx.runId,
      taskId: ctx.taskId,
      refs,
    };
    const entry = ctx.deps.host.postBoardEntry
      ? await ctx.deps.host.postBoardEntry(input)
      : ctx.deps.store.postBoardEntry(input);
    return { entry };
  },
});

const boardRead = defineCommand({
  name: "board.read",
  async handler(ctx, args) {
    const rawScopeType = optionalStr(args.scopeType);
    if (rawScopeType && !SCOPE_TYPES.has(rawScopeType as BoardScopeType)) {
      throw new CommandError(
        "bad_args",
        ctx.language === "en"
          ? `Invalid board scopeType: ${rawScopeType}`
          : `无效的黑板报层级：${rawScopeType}`,
        commandUsage(boardRead.descriptor),
      );
    }
    const scopeId = optionalStr(args.scopeId);
    const sinceSeq = num(args.sinceSeq);
    const limit = num(args.limit);
    const query: BoardReadQuery = {
      ...(rawScopeType ? { scopeType: rawScopeType as BoardScopeType } : {}),
      ...(scopeId ? { scopeId } : {}),
      ...(sinceSeq !== undefined ? { sinceSeq } : {}),
      ...(limit !== undefined ? { limit } : {}),
    };
    const result = ctx.deps.host.boardEntries
      ? await ctx.deps.host.boardEntries(query)
      : ctx.deps.store.boardEntries(query);
    const claimsChannelId = rawScopeType === "channel" ? scopeId : undefined;
    const claims = ctx.deps.host.boardClaims
      ? await ctx.deps.host.boardClaims(claimsChannelId)
      : ctx.deps.store.boardClaims(claimsChannelId);
    return { entries: result.entries, latestSeq: result.latestSeq, claims };
  },
});

const boardClaim = defineCommand({
  name: "board.claim",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    if (!ctx.runId) {
      throw new CommandError("no_run", text.errors.runInactive, text.hints.notConnected);
    }
    const paths = list(args.paths)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!paths.length) {
      throw new CommandError(
        "bad_args",
        text.errors.missingArgument("paths"),
        commandUsage(boardClaim.descriptor),
      );
    }
    const ttlSec = num(args.ttlSec);
    const channelId = (await currentChannelId(ctx)) ?? null;
    const existing = ctx.deps.host.boardClaims
      ? await ctx.deps.host.boardClaims(channelId ?? undefined)
      : ctx.deps.store.boardClaims(channelId ?? undefined);
    const conflicts = existing
      .filter((other) => other.runId !== ctx.runId)
      .filter((other) =>
        other.paths.some((held) => paths.some((want) => pathsOverlap(held, want))),
      );
    const input = {
      runId: ctx.runId,
      taskId: ctx.taskId,
      agentId: ctx.agentId,
      channelId,
      paths,
      ...(ttlSec !== undefined ? { ttlSec } : {}),
    };
    const claim = ctx.deps.host.claimBoardPaths
      ? await ctx.deps.host.claimBoardPaths(input)
      : ctx.deps.store.claimBoardPaths(input);
    return { claim, conflicts };
  },
});

export const boardCommands: readonly Command[] = [boardPost, boardRead, boardClaim];
