import { IconFileText, IconGitCompare, IconExternalLink } from "@tabler/icons-react";
import { useState } from "react";
import { contentKey } from "@align/contracts";

import { msg } from "../../lib/i18n.js";
import {
  useStore,
  useContentVersions,
  contentError,
  type ContentPreview,
  type ContentRef,
} from "../../store.js";
import { IconButton } from "../primitives.js";
import { ContentVersionDialog } from "./content-version.js";

import { canonicalBodyPath } from "../../store/work-body.js";
import { Section } from "./section.js";
import type { Work } from "./use-work.js";

/** Supporting files remain links; a body's file has only the work detail as its owner. */
export function WorkReferences({ work }: { work: Work }) {
  const s = useStore();
  const versions = useContentVersions(work.id);
  const [preview, setPreview] = useState<{ value: ContentPreview; adopted: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const show = (ref: ContentRef, adopted = false) => {
    setBusy(true);
    void versions
      .prepare(ref)
      .then((value) => setPreview({ value, adopted }))
      .catch((error) => s.toast(contentError(error)))
      .finally(() => setBusy(false));
  };
  const bodyPath = work.node ? canonicalBodyPath(work.node, s.contextResources) : undefined;
  const legacy = s.contextResources.filter(
    (resource) =>
      resource.navigation !== false &&
      resource.kind !== "feedback" &&
      resource.path !== bodyPath &&
      (resource.ownerId === work.id || work.node?.docs.includes(resource.path)),
  );
  const references = (
    versions.materials?.refs ?? legacy.map((r) => ({ kind: "context" as const, id: r.id }))
  ).flatMap((ref) => {
    const resource =
      ref.kind === "context" ? s.contextResources.find((r) => r.id === ref.id) : undefined;
    if ((bodyPath && resource?.path === bodyPath) || resource?.kind === "feedback") return [];
    const adopted = versions.materials?.adoptions
      .filter((a) => contentKey(a.ref) === contentKey(ref))
      .at(-1);
    return [
      {
        ref,
        path: resource?.path,
        title:
          resource?.title ??
          adopted?.title ??
          s.helpers.taskById(ref.id)?.title ??
          s.helpers.nodeById(ref.id)?.title ??
          ref.id,
        adopted,
      },
    ];
  });
  if (!references.length) return null;
  return (
    <>
      <Section title={msg("资料")}>
        <ul>
          {references.map((resource) => (
            <li key={contentKey(resource.ref)} className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  resource.adopted
                    ? show(resource.ref, true)
                    : resource.path
                      ? s.openFile(resource.path)
                      : show(resource.ref)
                }
                className="flex h-(--row) w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-[13px] text-text-2 hover:bg-hover"
              >
                <IconFileText size={15} className="shrink-0 text-text-3" />
                <span className="min-w-0 truncate">{resource.title}</span>
                {resource.adopted && (
                  <span className="shrink-0 whitespace-nowrap text-xs text-purple">
                    {msg("已采用")}
                  </span>
                )}
              </button>
              {resource.path && resource.adopted && (
                <IconButton label={msg("编辑源文档")} onClick={() => s.openFile(resource.path!)}>
                  <IconExternalLink size={14} />
                </IconButton>
              )}
              <IconButton
                label={msg("选择「{0}」的版本", resource.title)}
                disabled={busy}
                onClick={() => show(resource.ref)}
              >
                <IconGitCompare size={15} />
              </IconButton>
            </li>
          ))}
        </ul>
      </Section>
      {preview && (
        <ContentVersionDialog
          key={`${work.id}:${preview.value.requestId}`}
          preview={preview.value}
          initiallyAdopted={preview.adopted}
          adopt={() => versions.adopt(preview.value)}
          close={() => setPreview(null)}
        />
      )}
    </>
  );
}
