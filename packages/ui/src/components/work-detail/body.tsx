import { useEffect } from "react";

import { msg } from "../../lib/i18n.js";
import { resolveLink } from "../../screens/files/index.js";
import { EditorReferencePopover } from "../../shell/mention.js";
import { useOpenRef } from "../../shell/open-ref.js";
import { useFileSave } from "../../screens/files/save.js";
import {
  type ContextResource,
  useFileContentQuery,
  useProjectImages,
  useStore,
} from "../../store.js";
import { joinFrontMatter, MarkdownEditor, splitFrontMatter } from "../editor/index.js";
import { Button } from "../primitives.js";

import { canonicalBodyPath } from "../../store/work-body.js";
import { useBodySave } from "./body-save.js";
import type { Work, WorkActions } from "./use-work.js";

export { canonicalBodyPath, isWorkBodyResource, ownDocuments } from "../../store/work-body.js";

/*
 * The body is the work: what it is for, what was decided, what it now says.
 * It is one editable document under the title — click anywhere and write —
 * and it saves itself a moment after the typing stops. There is no edit mode
 * and no save button; the only prompt that ever appears is when someone else
 * changed the same text in the meantime.
 */

export function WorkBody({ work, actions }: { work: Work; actions: WorkActions }) {
  const s = useStore();
  const path = work.node ? canonicalBodyPath(work.node, s.contextResources) : undefined;
  const document = s.contextResources.find((item) => item.path === path);
  if (document)
    return (
      <section className="mt-5">
        <NodeDocument key={`${s.project?.repoRoot}:${document.path}`} document={document} />
      </section>
    );
  return (
    <section className="mt-5">
      <InlineBody
        key={`${s.project?.repoRoot}:${work.kind}:${work.id}`}
        id={`${work.kind}:${work.id}`}
        node={work.node?.id ?? work.task?.node}
        value={work.body}
        save={actions.saveBody}
        latest={actions.latestBody}
      />
    </section>
  );
}

/**
 * A body kept in the record itself. Typing schedules a save; the save is
 * refused when the stored text moved away from what this editor started from,
 * so a competing edit is never silently overwritten — the person chooses.
 */
function InlineBody({
  id,
  node,
  value,
  save,
  latest,
}: {
  id: string;
  /** Whose channel, documents and feedback the `@` list offers first. */
  node: string | undefined;
  value: string;
  save: (body: string) => Promise<boolean>;
  latest: () => string | undefined;
}) {
  const s = useStore();
  const images = useProjectImages();
  const openRef = useOpenRef();
  const body = useBodySave(`${s.project?.repoRoot ?? ""}\n${id}`, value, { save, latest });
  return (
    <div className="md-inline min-w-0">
      <MarkdownEditor
        path={`body:${id}`}
        label={msg("正文")}
        onUpload={images.uploadImage}
        readImage={images.readImage}
        value={body.text}
        quotes={[]}
        onChange={body.schedule}
        onSave={body.saveNow}
        onSelect={() => {}}
        onOpenFile={(href) => openRef(href, { newTab: true })}
        renderMention={(mention) => <EditorReferencePopover mention={mention} node={node} />}
      />
      {body.conflict !== null && (
        <div className="mt-3 rounded-md bg-tint-amber p-3 text-[12.5px] text-text-2">
          <p role="status">{msg("正文已被更新，请先核对当前内容。")}</p>
          <div className="mt-2 flex gap-2">
            <Button size="xs" onClick={() => void body.reload()}>
              {msg("载入当前正文")}
            </Button>
            <Button size="xs" onClick={body.keepLocal}>
              {msg("保存本地版本")}
            </Button>
          </div>
        </div>
      )}
      {body.failed && (
        <Button size="xs" onClick={() => body.saveNow()}>
          {msg("重试保存")}
        </Button>
      )}
      {body.state !== "clean" && body.conflict === null && (
        <p role="status" className="mt-2 text-[11.5px] text-text-3">
          {body.state === "saving" ? msg("保存中…") : msg("有未保存的修改")}
        </p>
      )}
    </div>
  );
}

/** A registered document as the body: read in place, saved by the file screen's own rules. */
function NodeDocument({ document }: { document: ContextResource }) {
  const s = useStore();
  const images = useProjectImages();
  const file = useFileContentQuery(document.path);
  const save = useFileSave(document.path);
  const observe = save.observe;
  useEffect(() => {
    if (file.data !== undefined) observe(file.data);
  }, [file.data, observe]);
  if (file.isPending)
    return (
      <p role="status" className="text-[13px] text-text-2">
        {msg("加载中…")}
      </p>
    );
  if (file.error)
    return (
      <p role="alert" className="text-[13px] text-red">
        {msg("读不到这个文件：{0}", String(file.error))}
      </p>
    );
  const content = splitFrontMatter(save.workingCopy ?? file.data ?? "");
  const serialize = (body: string) => joinFrontMatter({ frontMatter: content.frontMatter, body });
  return (
    <div>
      {save.conflict && (
        <div className="mb-3 rounded-md bg-tint-amber p-3 text-[12.5px] text-text-2">
          <p role="status">{msg("文件有外部更新，本地草稿已保留，自动保存已暂停。")}</p>
          <div className="mt-2 flex gap-2">
            <Button size="xs" onClick={() => void save.reload()}>
              {msg("载入文件当前内容")}
            </Button>
            <Button size="xs" onClick={save.keepLocal}>
              {msg("保存本地版本")}
            </Button>
          </div>
        </div>
      )}
      {save.error && (
        <p role="alert" className="mb-3 text-[12.5px] text-red">
          {msg("保存或读取失败，草稿仍保留：{0}", save.error)}
        </p>
      )}
      <MarkdownEditor
        path={document.path}
        onUpload={async (image) => {
          const destination = (await images.uploadImage(image)).split("/");
          const folder = document.path.split("/").slice(0, -1);
          while (folder.length && folder[0] === destination[0]) {
            folder.shift();
            destination.shift();
          }
          return `${"../".repeat(folder.length)}${destination.join("/")}`;
        }}
        readImage={(href) =>
          images.readImage(
            /^(?:[a-z][a-z0-9+.-]*:|\/\/|\.work\/assets\/)/i.test(href)
              ? href
              : resolveLink(document.path, href),
          )
        }
        value={content.body}
        quotes={[]}
        onChange={(body) => {
          const next = serialize(body);
          if (next !== (save.workingCopy ?? file.data)) save.schedule(next);
        }}
        onSave={(body) => save.saveNow(serialize(body))}
        onSelect={() => {}}
        onOpenFile={(href) => s.openFile(resolveLink(document.path, href), { newTab: true })}
      />
      {save.state !== "clean" && (
        <p role="status" className="mt-2 text-[11.5px] text-text-3">
          {save.state === "saving"
            ? msg("保存中…")
            : save.state === "saved"
              ? msg("已保存")
              : msg("有未保存的修改")}
        </p>
      )}
    </div>
  );
}
