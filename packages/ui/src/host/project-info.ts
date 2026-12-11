import { useMemo } from "react";
import { useLang } from "../lib/i18n.js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import type { RecentProject } from "../data/model.js";

import { useHost } from "./context.js";
import { toRecents } from "./vm.js";

/*
 * The two things about the repository that are not one of the Host's
 * collections: which repositories were opened before, and where this one
 * pushes to (32 §9). Both are optional Host capabilities — the browser dev
 * build has neither — and both are re-read when the open project changes.
 */

const NONE: RecentProject[] = [];

export interface ProjectInfo {
  recents: RecentProject[];
  /** `null` when the repository has no origin; `undefined` before the answer arrives. */
  remoteUrl?: string | null;
}

export function useProjectInfo(repoRoot: string | undefined): ProjectInfo {
  const host = useHost();
  const { lang } = useLang();
  const rawRecents = useQuery({
    queryKey: ["recent-projects", "raw", repoRoot ?? ""],
    staleTime: 0,
    // While the list is re-read for a project just switched to, keep showing the one we have:
    // an empty list for that moment drops every other project and the sidebar jumps.
    placeholderData: keepPreviousData,
    queryFn: async () => (await host.recentProjects?.()) ?? [],
    enabled: Boolean(host.recentProjects),
  }).data;
  const remote = useQuery({
    queryKey: ["remote-url", repoRoot ?? ""],
    queryFn: async () => (await host.remoteUrl?.()) ?? null,
    enabled: Boolean(host.remoteUrl && repoRoot),
  }).data;
  const recents = useMemo(() => {
    void lang;
    return rawRecents ? toRecents(rawRecents) : NONE;
  }, [rawRecents, lang]);
  return { recents, ...(remote !== undefined ? { remoteUrl: remote } : {}) };
}
