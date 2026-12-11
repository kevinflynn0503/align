import type { ContentRef, ContentVersion } from "@align/contracts";
import { contentKey } from "@align/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { useHost } from "../host/context.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "./context.js";

export type { ContentRef, ContentVersion } from "@align/contracts";
export interface ContentPreview {
  version: ContentVersion | undefined;
  adopted: ContentVersion | undefined;
  workRevision: string;
  requestId: string;
  workId: string;
  repoRoot: string;
}
export function contentError(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  if (/CONTENT_VERSION_CHANGED/.test(reason)) return msg("材料已更新，请重新查看后选择版本。");
  if (/WORK_CONTENT_CONFLICT/.test(reason)) return msg("工作内容已变化，请重新打开版本选择。");
  return reason;
}

/** All version operations stay bound to the work/project that opened the picker. */
export function useContentVersions(workId: string) {
  const s = useStore();
  const host = useHost();
  const client = useQueryClient();
  const root = s.project?.repoRoot ?? "";
  const scope = useMemo(() => ({ active: true, root, workId, host }), [root, workId, host]);
  useEffect(() => {
    scope.active = true;
    return () => {
      scope.active = false;
    };
  }, [scope]);
  const query = useQuery({
    queryKey: ["files", "work-materials", root, workId],
    queryFn: () => host.workMaterials!(workId, root),
    enabled: Boolean(root && workId && host.workMaterials),
  });
  const prepare = async (ref: ContentRef, revision?: string): Promise<ContentPreview> => {
    if (!host.readContentVersion || !host.captureContentVersion || !host.workMaterials)
      throw new Error(msg("这个 Host 暂不支持内容版本"));
    const materials = await host.workMaterials(workId, root);
    const adopted = materials.adoptions.filter((a) => contentKey(a.ref) === contentKey(ref)).at(-1);
    const fixed = adopted ? await host.readContentVersion(ref, root, adopted.revision) : undefined;
    let version: ContentVersion | undefined;
    try {
      if (revision) {
        try {
          version = await host.readContentVersion(ref, root, revision);
        } catch {
          version = await host.captureContentVersion(ref, revision, root);
        }
      } else {
        const current = await host.readContentVersion(ref, root);
        version = await host.captureContentVersion(ref, current.revision, root);
      }
    } catch (error) {
      if (revision || !fixed) throw error;
    }
    if (!scope.active) throw new Error(msg("项目或工作已切换"));
    return {
      version,
      adopted: fixed,
      workRevision: materials.revision,
      requestId: crypto.randomUUID(),
      workId,
      repoRoot: root,
    };
  };
  const adopt = async (preview: ContentPreview) => {
    if (
      !host.adoptContentVersion ||
      !host.workMaterials ||
      !scope.active ||
      !preview.version ||
      preview.workId !== workId ||
      preview.repoRoot !== root
    )
      return false;
    const receipt = await host.adoptContentVersion(
      {
        workId,
        ref: preview.version.ref,
        revision: preview.version.revision,
        expectedWorkRevision: preview.workRevision,
        requestId: preview.requestId,
      },
      root,
    );
    const readback = await host.workMaterials(workId, root);
    if (!readback.adoptions.some((a) => a.id === receipt.id && a.revision === receipt.revision))
      throw new Error(msg("版本采用结果未能确认，请重试。"));
    await client.invalidateQueries();
    return scope.active;
  };
  return {
    materials: query.data,
    error: query.error ? contentError(query.error) : null,
    prepare,
    adopt,
  };
}
