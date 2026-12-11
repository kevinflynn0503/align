import { HISTORY_SOURCES, type HistorySource } from "@align/contracts";
import { join } from "node:path";

import {
  claudeSessions,
  codexSessions,
  type HistoryQuery,
  type SessionDigest,
} from "./cli-history.js";
import { geminiSessions, kiroSessions, opencodeSessions } from "./cli-history-others.js";

/**
 * Which local CLIs keep a conversation history this Host can read, and how.
 * CLIs of the runtime catalog that are not listed keep nothing readable per
 * repository: Hermes' sessions carry no working directory, Antigravity's are
 * protobuf, and Cursor, Copilot, Kimi, Pi and DSH store histories this Host has
 * not been able to verify; they are not guessed at.
 */
const READERS: Record<HistorySource, (q: HistoryQuery) => Promise<SessionDigest[]>> = {
  claude: claudeSessions,
  codex: codexSessions,
  opencode: opencodeSessions,
  gemini: geminiSessions,
  kiro: kiroSessions,
};

export const historyReader = (tool: HistorySource) => READERS[tool];

/** Each CLI's state directory, honouring the overrides the CLI itself reads first. */
export function historyDirs(home: string, env: NodeJS.ProcessEnv = process.env) {
  return {
    claudeDir: env.CLAUDE_CONFIG_DIR || join(home, ".claude"),
    codexDir: env.CODEX_HOME || join(home, ".codex"),
    opencodeDir: join(env.XDG_DATA_HOME || join(home, ".local", "share"), "opencode"),
    geminiDir: join(home, ".gemini"),
    kiroDir: join(home, ".kiro"),
  };
}

export interface RepoConversations {
  readonly tool: HistorySource;
  readonly count: number;
  /** ISO time of the newest one. */
  readonly lastAt: string;
}

/** One entry per CLI that has conversations recorded against `query.root`, newest first. */
export async function repoConversations(query: HistoryQuery): Promise<RepoConversations[]> {
  const found = await Promise.all(
    HISTORY_SOURCES.map(async (tool) => {
      const sessions = await READERS[tool](query).catch(() => [] as SessionDigest[]);
      const lastAt =
        sessions
          .map((s) => s.lastAt)
          .sort()
          .at(-1) ?? "";
      return sessions.length ? [{ tool, count: sessions.length, lastAt }] : [];
    }),
  );
  return found.flat().sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
