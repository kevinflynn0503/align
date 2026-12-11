import { hostText, isProjectContentPath, projectNoteTitle } from "@align/contracts";
import { randomUUID } from "node:crypto";

import {
  CommandError,
  defineCommand,
  optionalStr,
  required,
  str,
  type Command,
  type CommandContext,
} from "../registry.js";

/**
 * `note.*`: an Agent reads and writes the project's Markdown notes through the same Host
 * methods the notes page uses. Hand-drawn canvases are the person's and are not offered.
 */

const unsupported = (ctx: CommandContext) => {
  const text = hostText(ctx.language);
  return new CommandError("unsupported", text.errors.unsupportedHere, text.hints.unknownCommand);
};
const say = (ctx: CommandContext, zh: string, en: string) => (ctx.language === "en" ? en : zh);

function notePath(ctx: CommandContext, id: string): string {
  const path = `.work/notes/${id}.md`;
  if (!isProjectContentPath(path))
    throw new CommandError(
      "bad_args",
      say(ctx, `不是有效的笔记 id：${id}`, `Not a valid note id: ${id}`),
      say(ctx, "用 note_list 查 id", "Look the id up with note_list"),
    );
  return path;
}

const noteList = defineCommand({
  name: "note.list",
  async handler(ctx, args) {
    if (!ctx.deps.host.notes) throw unsupported(ctx);
    const query = optionalStr(args.query)?.toLowerCase();
    const notes = (await ctx.deps.host.notes())
      .filter((note) => note.kind !== "canvas")
      .filter((note) => !query || note.title.toLowerCase().includes(query))
      .map((note) => ({ id: note.id, title: note.title, updatedAt: note.updatedAt }));
    return { notes };
  },
});

const noteRead = defineCommand({
  name: "note.read",
  async handler(ctx, args) {
    const { readNote } = ctx.deps.host;
    if (!readNote) throw unsupported(ctx);
    const id = required(hostText(ctx.language), noteRead.descriptor, args, "id");
    const content = await readNote(notePath(ctx, id));
    if (content === null)
      throw new CommandError(
        "unknown_note",
        say(ctx, `没有这篇笔记：${id}`, `No such note: ${id}`),
        say(ctx, "用 note_list 查 id", "Look the id up with note_list"),
      );
    return { id, title: projectNoteTitle(content), content };
  },
});

const noteWrite = defineCommand({
  name: "note.write",
  async handler(ctx, args) {
    const { readNote, writeNote } = ctx.deps.host;
    if (!readNote || !writeNote) throw unsupported(ctx);
    const text = hostText(ctx.language);
    required(text, noteWrite.descriptor, args, "content");
    const title = optionalStr(args.title);
    let content = str(args.content);
    if (title && projectNoteTitle(content) !== title) content = `# ${title}\n\n${content}`;
    const given = optionalStr(args.id);
    const id = given ?? randomUUID();
    const path = notePath(ctx, id);
    const current = await readNote(path);
    if (given && current === null)
      throw new CommandError(
        "unknown_note",
        say(ctx, `没有这篇笔记：${id}`, `No such note: ${id}`),
        say(ctx, "不给 id 即可新建", "Omit the id to create a note"),
      );
    const expected = args.expected === undefined ? undefined : str(args.expected);
    if (given && expected !== undefined && expected !== current)
      throw new CommandError(
        "conflict",
        say(ctx, "笔记在你读取之后被改过。", "The note changed after you read it."),
        say(ctx, "重新 note_read 后再改写", "Read it again with note_read, then rewrite"),
      );
    try {
      await writeNote(path, content, current);
    } catch (error) {
      if (error instanceof Error && error.message.includes("PROJECT_CONTENT_CONFLICT"))
        throw new CommandError(
          "conflict",
          say(ctx, "笔记刚被别处改过。", "The note was just changed elsewhere."),
          say(ctx, "重新 note_read 后再改写", "Read it again with note_read, then rewrite"),
        );
      throw error;
    }
    return { id, title: projectNoteTitle(content), created: !given };
  },
});

export const noteCommands: readonly Command[] = [noteList, noteRead, noteWrite];
