import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useHost } from "../host/context.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "./context.js";

/** Rename, delete, unregister and register what the context directory lists; the directory re-reads after each. */
export function useContextRecords() {
  const host = useHost();
  const client = useQueryClient();
  const root = useStore().project?.repoRoot;
  const refresh = () => client.invalidateQueries({ queryKey: ["files"] });
  const unsupported = () => new Error(msg("当前 Host 不支持这个操作"));
  return {
    canRenameCanvas: Boolean(host.renameCanvas),
    canDeleteCanvas: Boolean(host.deleteCanvas),
    canUnregister: Boolean(host.unregisterContext),
    canRegister: Boolean(host.registerContext && host.repoFilePaths),
    renameCanvas: async (id: string, title: string): Promise<void> => {
      if (!host.renameCanvas) throw unsupported();
      await host.renameCanvas(id, title);
      await refresh();
    },
    deleteCanvas: async (id: string): Promise<void> => {
      if (!host.deleteCanvas) throw unsupported();
      await host.deleteCanvas(id);
      await refresh();
    },
    unregister: async (id: string): Promise<void> => {
      if (!host.unregisterContext) throw unsupported();
      await host.unregisterContext(id);
      await refresh();
    },
    /** An existing repository file becomes context; a person picking it makes it adopted. */
    register: async (input: { path: string; title: string; owner?: string }): Promise<void> => {
      if (!host.registerContext) throw unsupported();
      await host.registerContext({ ...input, status: "adopted" }, root);
      await refresh();
    },
  };
}

/** The repository files a person can register; read only while the picker is open. */
export function useRepoFilePaths(enabled: boolean) {
  const host = useHost();
  const root = useStore().project?.repoRoot ?? "";
  return useQuery({
    queryKey: ["files", "repo-paths", root],
    queryFn: () => (host.repoFilePaths ? host.repoFilePaths(root) : Promise.resolve([])),
    enabled: enabled && Boolean(root),
  });
}
