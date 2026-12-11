import type { ReportItem, UnderstandingSection } from "@align/contracts";
import { hostText } from "@align/contracts";
import { randomUUID } from "node:crypto";

import { CommandError, defineCommand, optionalStr, str, type Command } from "../registry.js";

/*
 * The front desk's two voices (36 §6, §7): `brief.*` writes the shared
 * understanding the person sees at the top of the screen; `report` puts one
 * line into 待处理 without interrupting anyone.
 */

const SECTIONS: readonly UnderstandingSection[] = ["goal", "boundaries", "current", "open"];
const TONES = ["progress", "done", "blocked", "drift"] as const;

const now = () => new Date().toISOString();

const briefGet = defineCommand({
  name: "brief.get",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const read = ctx.deps.host.understanding;
    if (!read)
      throw new CommandError("unsupported", text.errors.unsupportedHere, text.hints.notConnected);
    const areaId = optionalStr(args.area) ?? null;
    // Comments a person left on this node's documents; the coordinator would
    // otherwise never see them (they live only in `.work/annotations.yaml`).
    // One already turned into a task is handled, so only the open ones count.
    const annotations = ((await ctx.deps.host.annotationsOwnedBy?.(areaId)) ?? []).filter(
      (annotation) => !annotation.taskId,
    );
    return {
      understanding: await read(areaId),
      ...(annotations.length
        ? {
            annotations: annotations.map(({ id, path, quote, comment, author, taskId }) => ({
              id,
              path,
              quote,
              comment,
              author,
              taskId,
            })),
          }
        : {}),
    };
  },
});

const briefUpdate = defineCommand({
  name: "brief.update",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const write = ctx.deps.host.updateUnderstanding;
    if (!write)
      throw new CommandError("unsupported", text.errors.unsupportedHere, text.hints.notConnected);
    const section = str(args.section) as UnderstandingSection;
    if (!SECTIONS.includes(section))
      throw new CommandError(
        "bad_section",
        text.errors.badSection(SECTIONS.join(" | ")),
        text.hints.unknownCommand,
      );
    const understanding = await write(
      optionalStr(args.area) ?? null,
      section,
      str(args.text),
      "agent",
    );
    return { ok: true, understanding };
  },
});

const report = defineCommand({
  name: "report",
  async handler(ctx, args) {
    const tone = (optionalStr(args.tone) ?? "progress") as ReportItem["tone"];
    if (!TONES.includes(tone)) {
      const text = hostText(ctx.language);
      throw new CommandError(
        "bad_tone",
        text.errors.badSection(TONES.join(" | ")),
        text.hints.unknownCommand,
      );
    }
    const body = str(args.text);
    const item: ReportItem = {
      id: randomUUID(),
      kind: "report",
      tone,
      runId: ctx.runId,
      taskId: optionalStr(args.task) ?? ctx.taskId,
      agentId: ctx.agentId,
      createdAt: now(),
      title: body.split("\n")[0]!.slice(0, 120),
      body,
    };
    ctx.deps.store.inbox.set(item.id, item);
    ctx.deps.store.emit("inbox", [item.id]);
    if (ctx.runId) ctx.deps.store.push(ctx.runId, { kind: "inbox", at: now(), item });
    return { ok: true, id: item.id };
  },
});

export const briefCommands: readonly Command[] = [briefGet, briefUpdate, report];
