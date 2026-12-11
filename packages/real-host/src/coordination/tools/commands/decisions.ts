import { commandByName, commandUsage, hostText } from "@align/contracts";

import {
  CommandError,
  defineCommand,
  optionalStr,
  type Command,
  type CommandArgs,
  type CommandContext,
} from "../registry.js";

/*
 * `.work/decisions/<node id>.md` belongs to the Host, not to the Run.
 *
 * It is in the managed set (`WorkflowFiles.gitManagedPaths`), and
 * `coordination/engine/verification.ts` both excludes managed paths from the
 * candidate commit and refuses a worktree candidate that touched them. A Run
 * that appended the file with its own write tools therefore had its decision
 * thrown away with the worktree, or turned the verification gate red — while on
 * a shared workspace it raced the Host's own compare-and-set writer
 * (`work/conversation-conclusions.ts`, `work/design-comparisons.ts`) and could
 * overwrite it. This command is the way in: one queued, atomic, compared write
 * through the Host, with the same ownership rule as every other `.work/` record.
 */

/** The decisions file of the node that owns the work; the project's when it has none. */
export function decisionsFileFor(areaId: string | null): string {
  return `.work/decisions/${areaId || "project"}.md`;
}

/**
 * The file with one more decision on the end. `null` means it does not exist
 * yet, which starts the same `# 决策` document the conclusion-adoption path
 * writes (`work/conversation-conclusion-work.ts`), so both writers keep
 * producing one readable file.
 */
export function decisionEntry(before: string | null, text: string): string {
  const base = before ?? "# 决策\n";
  return `${base.trimEnd()}${base.trim() ? "\n\n" : ""}## 决定\n\n${text.trim()}\n`;
}

/** The narrow slice of `ProjectContentFiles` an append needs. */
export interface DecisionContent {
  read(path: string): Promise<string | null>;
  write(path: string, content: string, expectedContent: string | null): Promise<void>;
}

/** How many times an append retries after another writer got there first. */
const ATTEMPTS = 4;

/**
 * Append one decision. The write carries the bytes it merged from, so a
 * competing writer is refused (`PROJECT_CONTENT_CONFLICT`) rather than
 * overwritten; the retry then merges onto their version instead of dropping it.
 */
export async function appendDecision(
  content: DecisionContent,
  path: string,
  text: string,
): Promise<void> {
  const decision = text.trim();
  if (!decision) throw new Error("A decision needs text");
  for (let attempt = 1; ; attempt++) {
    const before = await content.read(path);
    try {
      await content.write(path, decisionEntry(before, decision), before);
      return;
    } catch (error) {
      if (
        attempt === ATTEMPTS ||
        !(error instanceof Error) ||
        !error.message.includes("PROJECT_CONTENT_CONFLICT")
      )
        throw error;
    }
  }
}

export async function handleTaskDecision(
  ctx: CommandContext,
  args: CommandArgs,
): Promise<{ readonly ok: true; readonly path: string }> {
  const text = hostText(ctx.language);
  const append = ctx.deps.host.appendDecision;
  if (!append)
    throw new CommandError("unsupported", text.errors.unsupportedHere, text.hints.notConnected);
  const body = optionalStr(args.text);
  if (!body) {
    const descriptor = commandByName("task.decision");
    throw new CommandError(
      "bad_args",
      text.errors.missingArgument("text"),
      descriptor ? commandUsage(descriptor) : text.hints.unknownCommand,
    );
  }
  const { path } = await append(optionalStr(args.task) ?? ctx.taskId, body);
  return { ok: true, path };
}

export const decisionCommands: readonly Command[] = [
  defineCommand({ name: "task.decision", handler: handleTaskDecision }),
];
