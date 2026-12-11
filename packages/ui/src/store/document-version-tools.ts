import {
  contentKey,
  makeDocumentAnchor,
  sameDocumentAnchor,
  type Annotation,
  type ContentRef,
  type ContentVersion,
  type DocumentSelectionAnchor,
} from "@align/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useHost } from "../host/context.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "./context.js";

export interface DocumentRestoreReceipt {
  readonly fromRevision: string;
  readonly restoredRevision: string;
  readonly readback: ContentVersion;
}

export function documentVersionError(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  if (/CONTENT_VERSION_CHANGED|FILE_CONTENT_CONFLICT/.test(reason))
    return msg("文档已更新，恢复未执行；当前草稿仍保留。");
  return reason;
}

/** Versioned notes and restore both reuse the project's one ContentVersion authority. */
export function useDocumentVersionTools(path: string, ref: ContentRef | null) {
  const host = useHost();
  const store = useStore();
  const client = useQueryClient();
  const root = store.project?.repoRoot ?? "";
  const historyKey = ref ? `${root}\0${contentKey(ref)}` : "";
  const [requestedHistory, setRequestedHistory] = useState<string | null>(null);
  const historyRequested = requestedHistory === historyKey;
  const notesQuery = useQuery({
    queryKey: ["annotations", "document", root, path],
    queryFn: () => host.annotations(root),
    enabled: Boolean(root && ref),
  });
  const notes = useMemo(
    () => (notesQuery.data ?? []).filter((note) => note.path === path),
    [notesQuery.data, path],
  );
  const revisions = useMemo(
    () => [
      ...new Set(
        notes.flatMap((note) =>
          note.anchor && ref && contentKey(note.anchor.ref) === contentKey(ref)
            ? [note.anchor.revision]
            : [],
        ),
      ),
    ],
    [notes, ref],
  );
  const supported = Boolean(root && ref && host.readContentVersion && host.captureContentVersion);
  const current = useQuery({
    queryKey: ["files", "document-version", root, ref && contentKey(ref)],
    queryFn: () => host.readContentVersion!(ref!, root),
    enabled: supported && (historyRequested || revisions.length > 0),
  });
  const history = useQuery({
    queryKey: ["files", "document-history", root, ref && contentKey(ref), revisions],
    queryFn: () =>
      host.listContentVersions
        ? host.listContentVersions(ref!, root)
        : Promise.all(revisions.map((revision) => host.readContentVersion!(ref!, root, revision))),
    enabled: supported && (historyRequested || revisions.length > 0),
  });

  const addAnnotation = async (
    selection: DocumentSelectionAnchor,
    comment: string,
    working: string,
    persisted: string,
  ): Promise<Annotation> => {
    if (!root || !ref || !host.readContentVersion || !host.captureContentVersion)
      throw new Error(msg("这个 Host 暂不支持内容版本"));
    const disk = await host.readFile(path, root);
    if (disk !== working) {
      if (disk !== persisted) throw new Error("FILE_CONTENT_CONFLICT");
      await host.writeFile(path, working, root, disk);
      if ((await host.readFile(path, root)) !== working) throw new Error("FILE_READBACK_FAILED");
    }
    const version = await host.readContentVersion(ref, root);
    if (version.path !== path || version.body !== working)
      throw new Error("CONTENT_VERSION_CHANGED");
    const captured = await host.captureContentVersion(ref, version.revision, root);
    const anchor = makeDocumentAnchor(ref, captured.revision, selection);
    const receipt = await host.saveAnnotation(
      {
        path,
        quote: selection.quote,
        comment,
        author: "human",
        taskId: null,
        anchor,
      },
      root,
    );
    const readback = (await host.annotations(root)).find((note) => note.id === receipt.id);
    if (!readback?.anchor || !sameDocumentAnchor(readback.anchor, anchor))
      throw new Error(msg("批注保存结果未能确认，请重试。"));
    await client.invalidateQueries();
    return readback;
  };

  const removeAnnotation = async (id: string): Promise<void> => {
    if (!root) throw new Error(msg("项目或工作已切换"));
    await host.deleteAnnotation(id, root);
    if ((await host.annotations(root)).some((note) => note.id === id))
      throw new Error(msg("批注删除结果未能确认，请重试。"));
    await client.invalidateQueries({ queryKey: ["annotations"] });
  };

  /** Undo of a delete: the same note saved again under its own id. */
  const restoreAnnotation = async (note: Annotation): Promise<void> => {
    if (!root) throw new Error(msg("项目或工作已切换"));
    await host.saveAnnotation(
      {
        id: note.id,
        path: note.path,
        quote: note.quote,
        comment: note.comment,
        author: note.author,
        taskId: note.taskId,
        ...(note.anchor ? { anchor: note.anchor } : {}),
      },
      root,
    );
    if (!(await host.annotations(root)).some((entry) => entry.id === note.id))
      throw new Error(msg("批注保存结果未能确认，请重试。"));
    await client.invalidateQueries({ queryKey: ["annotations"] });
  };

  const restore = async (
    revision: string,
    expectedCurrentRevision: string,
  ): Promise<DocumentRestoreReceipt> => {
    if (!root || !ref || !host.readContentVersion || !host.captureContentVersion)
      throw new Error(msg("这个 Host 暂不支持内容版本"));
    try {
      const target = await host.readContentVersion(ref, root, revision);
      const before = await host.readContentVersion(ref, root);
      if (before.revision !== expectedCurrentRevision) throw new Error("CONTENT_VERSION_CHANGED");
      await host.captureContentVersion(ref, before.revision, root);
      await host.writeFile(path, target.body, root, before.body);
      const readback = await host.readContentVersion(ref, root);
      if (readback.revision !== target.revision || readback.body !== target.body)
        throw new Error("FILE_READBACK_FAILED");
      return {
        fromRevision: before.revision,
        restoredRevision: target.revision,
        readback,
      };
    } finally {
      await client.invalidateQueries({ queryKey: ["files"] });
    }
  };

  return {
    supported,
    notes,
    current: current.data,
    versions: history.data ?? [],
    loading: current.isPending || history.isPending,
    error: current.error ?? history.error ?? notesQuery.error,
    requestHistory: () => setRequestedHistory(historyKey),
    addAnnotation,
    removeAnnotation,
    restoreAnnotation,
    restore,
  };
}
