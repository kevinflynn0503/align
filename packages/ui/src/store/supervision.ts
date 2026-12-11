import type { SupervisionReadback } from "@align/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { useHost } from "../host/context.js";
import { useStore } from "./context.js";

const wakes = new Set([
  "project",
  "areas",
  "tasks",
  "runs",
  "workspaces",
  "inbox",
  "reviews",
  "files",
]);

export function useSupervision(workId: string) {
  const host = useHost();
  const root = useStore().project?.repoRoot ?? "";
  const supported = Boolean(host.supervisionSnapshot);
  const enabled = Boolean(root && workId && supported);
  const query = useQuery<SupervisionReadback>({
    queryKey: ["supervision", root, workId],
    enabled,
    queryFn: () => host.supervisionSnapshot!(workId, root),
  });
  const { refetch } = query;
  useEffect(() => {
    if (!enabled) return;
    return host.subscribe((change) => {
      if (wakes.has(change.collection)) void refetch();
    });
  }, [host, refetch, enabled]);
  return { supported, readback: query.data, error: query.error };
}
