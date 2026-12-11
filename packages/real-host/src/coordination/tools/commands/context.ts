import { hostText } from "@align/contracts";

import { CommandError, defineCommand, optionalStr, type Command } from "../registry.js";

/*
 * `context.*` — the only way an Agent changes `.work/context.yaml`. The Host
 * owns the file (it is managed; a worktree candidate that touched it is
 * refused), so each command is one queued, validated write.
 */

const unsupported = (ctx: { language: "zh" | "en" }) => {
  const text = hostText(ctx.language);
  return new CommandError("unsupported", text.errors.unsupportedHere, text.hints.notConnected);
};

const register = defineCommand({
  name: "context.register",
  async handler(ctx, args) {
    const write = ctx.deps.host.registerContext;
    if (!write) throw unsupported(ctx);
    const status = optionalStr(args.status) ?? "draft";
    let owner = optionalStr(args.owner);
    if (!owner && ctx.taskId)
      owner = (await ctx.deps.host.tasks()).find((task) => task.id === ctx.taskId)?.areaId;
    const entry = await write({
      path: optionalStr(args.path) ?? "",
      title: optionalStr(args.title) ?? "",
      status,
      ...(optionalStr(args.kind) ? { kind: optionalStr(args.kind)! } : {}),
      ...(optionalStr(args.export) ? { exportName: optionalStr(args.export)! } : {}),
      ...(owner ? { owner } : {}),
    }).catch((error: unknown) => {
      throw new CommandError("bad_args", (error as Error).message, "align context register --help");
    });
    return { ok: true, id: entry.id, path: entry.path, status: entry.status };
  },
});

const archive = defineCommand({
  name: "context.archive",
  async handler(ctx, args) {
    const write = ctx.deps.host.archiveContext;
    if (!write) throw unsupported(ctx);
    const id = optionalStr(args.id);
    const path = optionalStr(args.path);
    if (!id && !path)
      throw new CommandError("bad_args", "Pass id or path.", "align context archive --id <id>");
    const entry = await write({
      ...(id ? { id } : {}),
      ...(path ? { path } : {}),
    }).catch((error: unknown) => {
      throw new CommandError("bad_args", (error as Error).message, "align context health");
    });
    return { ok: true, id: entry.id, path: entry.path, status: entry.status };
  },
});

const health = defineCommand({
  name: "context.health",
  async handler(ctx) {
    const read = ctx.deps.host.contextHealth;
    if (!read) throw unsupported(ctx);
    return { report: await read() };
  },
});

export const contextCommands: readonly Command[] = [register, archive, health];
