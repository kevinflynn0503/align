import type { Agent, ContentVersion, Run, Task, TimelineEvent } from "@align/contracts";
import { areaChain } from "@align/contracts";
import { join } from "node:path";
import { sessionScopeOf } from "../../work/session-scope.js";

import { resolveAgentEnvironment } from "../../runtime/agent-environment.js";
import { redactInput, redactProse, redactText, redactValue } from "../../runtime/redact.js";
import { MIN_SECRET_LENGTH } from "../../runtime/secrets.js";
import type { SkillInput, TurnResult } from "../../runtime/types.js";
import type { EngineDeps } from "./deps.js";
import { registeredDocs } from "./input.js";
import { type LiveSession, runDirOf, type SessionPool } from "./sessions.js";
import { stagePromptImages } from "./prompt-images.js";
import type { SavedAttachment } from "./turn-attachments.js";
import { saveNativeTurnReceipt } from "../../work/native-turn-receipt.js";

/**
 * One turn: the Run's bridge token and MCP configuration, the Agent's session
 * (opened or reused, 32 §5.4), the prompt, and the events it streams back.
 * The stop point is what `prompt()` resolves with (§5.2).
 */

export interface TurnRequest {
  readonly run: Run;
  readonly agent: Agent;
  readonly cwd: string;
  /** Sections ③–⑤ of 32 §6.2 (or the person's sentence for a chat turn). */
  readonly prompt: string;
  /** Sections ① ②; the runtime decides how to deliver it. */
  readonly systemPrompt: string;
  readonly task?: Task | undefined;
  /** The Agent's skills for this turn (32 §6.3). */
  readonly skills: readonly SkillInput[];
  /** Dispatched work in its own worktree of `cwd`; the result carries its branch. */
  readonly isolation?: "worktree" | undefined;
  /** Fixed image ContentVersions; only the turn gets temporary absolute paths. */
  readonly images?: readonly ContentVersion[] | undefined;
  /** Files the person attached to this message, already copied into the Run. */
  readonly files?: readonly SavedAttachment[] | undefined;
  /** Called for every event the session streams; feeds the inactivity watchdog. */
  readonly onActivity?: (() => void) | undefined;
  /** Called once the daemon reports it began the turn, i.e. the CLI gets the prompt. */
  readonly onStarted?: (() => void) | undefined;
}

const now = () => new Date().toISOString();

/** Upstream's server ingest rules, after the exact secret values; ids, kinds, statuses and paths stay. */
function redactEvent(streamed: TimelineEvent, secrets: readonly string[]): TimelineEvent {
  const event = redactValue(streamed, secrets);
  switch (event.kind) {
    case "message":
    case "reasoning":
    case "error":
      return { ...event, text: redactText(event.text) };
    case "tool":
      return {
        ...event,
        input: redactInput(event.input),
        ...(event.output !== undefined ? { output: redactText(event.output) } : {}),
      };
    case "diff":
      return event.patch === undefined ? event : { ...event, patch: redactText(event.patch) };
    default:
      return event;
  }
}

export async function takeTurn(
  deps: EngineDeps,
  sessions: SessionPool,
  live: Map<string, LiveSession>,
  request: TurnRequest,
): Promise<TurnResult> {
  const { store, bridge } = deps;
  const { run, agent, task } = request;
  const language = deps.project().language;
  // Model and effort come from the Run record, so a per-turn override recorded
  // there is what the session is opened (or reopened) with.
  const { model, effort } = store.runs.get(run.id) ?? run;
  const token = bridge.register(run.id, async () => {
    const areas = await deps.areas();
    const current = task ? ((await deps.tasks()).find((t) => t.id === task.id) ?? task) : null;
    return {
      run: store.runs.get(run.id) ?? run,
      task: current,
      context: current
        ? await deps.context.readContext(registeredDocs(areaChain(areas, current.areaId)))
        : [],
      checks: deps.project().checks,
      agentName: agent.name,
      language,
    };
  });
  try {
    const dir = runDirOf(store, run.id);
    const scope = sessionScopeOf(run);
    const session = await sessions
      .open({
        run,
        agent,
        cwd: request.cwd,
        systemPrompt: request.systemPrompt,
        model,
        effort,
        bridgeToken: token,
        skills: request.skills,
        isolation: request.isolation,
      })
      .catch((error: unknown) => {
        store.push(run.id, {
          kind: "progress",
          at: now(),
          text: error instanceof Error ? error.message : String(error),
        });
        return null;
      });
    if (!session) return { stop: "error", sessionId: null, finalText: "" };
    const outcome = store.runs.get(run.id)?.outcome;
    if (outcome !== "running" && outcome !== "waiting_human") {
      await sessions.drop(agent.id, scope);
      return { stop: "error", sessionId: null, finalText: "" };
    }
    const staged = await stagePromptImages(dir, request.images ?? []).catch(
      async (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        store.push(run.id, { kind: "progress", at: now(), text: message });
        await sessions.drop(agent.id, scope);
        return message;
      },
    );
    if (typeof staged === "string")
      return { stop: "error", sessionId: null, finalText: "", error: staged };
    // The Agent's credentials and the Run's token never reach the timeline.
    const execEnv = await deps.runtimes.executionEnvironmentFor(agent).catch(() => process.env);
    let agentSecrets: string[] = [];
    try {
      agentSecrets = Object.values(resolveAgentEnvironment(agent.envRefs, execEnv));
    } catch {
      agentSecrets = [];
    }
    const secrets = [token, ...agentSecrets].filter((s) => s.length >= MIN_SECRET_LENGTH);
    const turnStart = (store.events.get(run.id) ?? []).length;
    live.set(run.id, session);
    const raw = await session.session
      .prompt(
        {
          text: request.prompt,
          images: staged.images,
          ...(request.files?.length ? { files: request.files } : {}),
          // What the agent hands over stays with the Run.
          outputDir: join(dir, "files"),
        },
        (streamed) => {
          request.onActivity?.();
          if (streamed.kind === "turn" && streamed.phase === "started") request.onStarted?.();
          const event = redactEvent(streamed, secrets);
          store.push(run.id, event);
          // Only the closing half of a call counts, or every file would count twice.
          if (
            event.kind === "tool" &&
            event.status !== "running" &&
            (event.category === "edit" || event.category === "write")
          ) {
            const current = store.runs.get(run.id);
            if (current) store.updateRun(run.id, { changedFiles: current.changedFiles + 1 });
          }
        },
      )
      .finally(() => staged.cleanup());
    const result = {
      ...raw,
      finalText: redactProse(raw.finalText, secrets),
      ...(raw.error ? { error: redactText(raw.error, secrets) } : {}),
    };
    live.delete(run.id);
    await bridge.releaseProcesses(run.id);
    if (result.stop !== "end_turn") await sessions.drop(agent.id, scope);
    await saveNativeTurnReceipt(dir, {
      runId: run.id,
      runtimeId: session.runtimeId,
      sessionId: result.sessionId,
      stop: result.stop,
      finalText: result.finalText,
      recordedAt: now(),
    });
    // Persist the runtime actually opened, even if settings change while the turn runs,
    // and where the daemon ran it: the next turn resumes from there, also after a restart.
    if (result.sessionId)
      store.setSessionFor(agent.id, scope, session.runtimeId, {
        sessionId: result.sessionId,
        workDir: result.workDir ?? null,
      });
    const declared = bridge.summaryOf(run.id);
    if (run.taskId !== "" && result.stop === "end_turn") {
      const turnEvents = (store.events.get(run.id) ?? []).slice(turnStart);
      const hadActiveWriteback = turnEvents.some(
        (e) => e.kind === "message" && e.writebackSource === "mcp",
      );
      const rawSummary = declared?.trim() || result.finalText.trim();
      const toolActions = turnEvents.filter(
        (e) => e.kind === "tool" && e.status !== "running",
      ).length;
      const diffActions = turnEvents.filter((e) => e.kind === "diff").length;
      if (!hadActiveWriteback && (rawSummary !== "" || toolActions > 0 || diffActions > 0)) {
        const synthesized =
          rawSummary ||
          (language === "en"
            ? `Completed turn (${toolActions} tool actions).`
            : `本轮执行完成（共 ${toolActions} 次工具操作）。`);
        const redactedSummary = redactProse(synthesized.slice(0, 4000), secrets);
        store.push(run.id, {
          kind: "message",
          at: now(),
          role: "agent",
          text: redactedSummary,
          writebackSource: "fallback",
        });
        return { ...result, finalText: result.finalText || redactedSummary };
      }
    }
    return declared && !result.finalText
      ? { ...result, finalText: redactProse(declared, secrets) }
      : result;
  } finally {
    live.delete(run.id);
    await bridge.release(run.id);
  }
}
