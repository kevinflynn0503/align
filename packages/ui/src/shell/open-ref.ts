import { useCallback } from "react";

import { type NavigateOptions, useStore } from "../store.js";

/*
 * Where a reference leads. `@#channel` opens the channel, `@app:id` the app,
 * `@memory:id` the memories, `@feedback:id` the feedback collection, a task
 * id (with or without `@`) its detail, and a registered path the file. The
 * same answer serves agent messages, Markdown links written by `@` in a body,
 * and anything else that shows a reference.
 */

type Store = ReturnType<typeof useStore>;

/** The action a reference opens, or `undefined` when it names nothing known. */
export function refTarget(
  s: Store,
  token: string,
  options?: NavigateOptions,
): (() => void) | undefined {
  const clean = token.startsWith("@") ? token.slice(1) : token;
  if (clean.startsWith("#")) {
    const id = clean.slice(1);
    return s.helpers.nodeById(id)
      ? () => s.setRoute({ screen: "channel", channelId: id }, options)
      : undefined;
  }
  if (clean.startsWith("app:")) {
    const appId = clean.slice(4);
    return s.personalApps.some((a) => a.manifest.id === appId)
      ? () => s.setRoute({ screen: "personal-app", appId }, options)
      : undefined;
  }
  if (clean.startsWith("memory:")) return () => s.go("memories", options);
  if (clean.startsWith("feedback:")) {
    const collection = s.contextResources.find((r) => r.kind === "feedback");
    return collection ? () => s.openFile(collection.path, options) : undefined;
  }
  if (s.helpers.taskById(clean)) return () => s.open({ kind: "task", id: clean, tab: "detail" });
  if (token.startsWith("@") ? s.filePaths.includes(clean) : !/^[a-z][a-z0-9+.-]*:/i.test(clean))
    return () => s.openFile(clean, options);
  return undefined;
}

/** Open a reference; plain relative paths fall through to the file opener. True when handled. */
export function useOpenRef(): (ref: string, options?: NavigateOptions) => boolean {
  const s = useStore();
  return useCallback(
    (ref, options) => {
      const action = refTarget(s, ref, options);
      action?.();
      return Boolean(action);
    },
    [s],
  );
}
