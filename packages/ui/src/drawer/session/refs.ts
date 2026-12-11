import { useMemo } from "react";

import type { RefLinks } from "../../components/markdown.js";
import { refTarget } from "../../shell/open-ref.js";
import { useStore } from "../../store.js";

/**
 * What a reference in an agent's message opens: a task id its detail, a repo
 * path the file, `@agent` that agent's conversation (its live task, else any
 * task it owns). `@t-id` reads as the task; `@#channel`, `@app:`, `@memory:`,
 * `@feedback:` and `@path` open what the `@` menu put there. Anything unknown
 * stays plain text.
 */
export function useRefLinks(): RefLinks {
  const s = useStore();
  const { tasks, filePaths, agents, helpers, open, openFile } = s;
  return useMemo<RefLinks>(() => {
    const taskIds = new Set(tasks.map((t) => t.id));
    const files = new Set(filePaths);
    const conversationOf = (agentId: string) => {
      const mine = tasks.filter((t) => helpers.ownerOf(t).agent?.id === agentId);
      return mine.find((t) => t.status === "running" || t.status === "waiting") ?? mine[0];
    };
    return {
      resolve(token) {
        if (token.startsWith("@")) {
          const name = token.slice(1);
          if (agents.some((a) => a.id === name)) {
            const t = conversationOf(name);
            return t ? () => open({ kind: "task", id: t.id, tab: "chat" }) : undefined;
          }
          return refTarget(s, token);
        }
        if (taskIds.has(token)) return () => open({ kind: "task", id: token, tab: "detail" });
        if (files.has(token)) return () => openFile(token);
        return undefined;
      },
    };
  }, [s, tasks, filePaths, agents, helpers, open, openFile]);
}
