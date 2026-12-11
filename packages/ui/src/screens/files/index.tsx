import { IconArrowLeft } from "@tabler/icons-react";
import { AnimatePresence, motion } from "motion/react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";

import { Button, Segment } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useContextAssetQuery, useFileContentQuery, useStore } from "../../store.js";
import { isCanvasPath } from "../canvas/free/scene.js";

import { ExternalPagePreview, hasExternalPreview } from "./component-preview/external.js";
import { Document } from "./document.js";
import { useFileSave } from "./save.js";
import { isMarkdown } from "./viewers/index.js";

/*
 * One registered file, read where it is opened. Markdown is edited in place —
 * no preview, no modes — and every other writable text file keeps the source
 * editor behind a 编辑 switch. A free canvas (interaction.md §7.4) is the whole
 * screen: Excalidraw over the scene file, with contextual drawing tools; routine
 * saving stays quiet, and failures remain actionable in the content.
 *
 * Whether a file can be edited follows the resource, never a project mode:
 * the Host writes the registered kinds below and refuses the rest, and the
 * screen says so up front instead of letting a save fail. Margin notes and
 * the git views are not wired to `.work/` and are not offered here.
 */

/** Registered kinds the Host accepts a `writeFile` for; a canvas has its own screen. */
const WRITABLE_KINDS = new Set(["document", "skill", "diagram"]);

// Excalidraw is its own chunk, fetched the first time a canvas is opened: it is
// most of a megabyte nobody reading a document needs.
const CanvasFile = lazy(() =>
  import("../canvas/free/index.js").then((module) => ({ default: module.CanvasFile })),
);

/** `docs/a.md` + `../b.md` → `b.md`; a leading slash means the repository root. */
export function resolveLink(from: string, href: string): string {
  const hash = href.indexOf("#");
  const target = hash < 0 ? href : href.slice(0, hash);
  const fragment = hash < 0 ? "" : href.slice(hash);
  if (!target) return `${from.split("#")[0]}${fragment}`;
  const parts = target.startsWith("/") ? [] : from.split("#")[0]!.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/") + fragment;
}

function ContextImage({ path, title }: { path: string; title: string }) {
  const asset = useContextAssetQuery(path);
  if (asset.isPending)
    return <div className="px-5 pt-6 text-[12.5px] text-text-3">{msg("读取中…")}</div>;
  if (asset.error || !asset.data) {
    return (
      <p role="alert" className="px-5 py-4 text-[12.5px] text-red">
        {msg(
          "读不到这个文件：{0}",
          asset.error instanceof Error ? asset.error.message : msg("图片不可用"),
        )}
      </p>
    );
  }
  return (
    <div className="py-6">
      <img
        src={asset.data}
        alt={title}
        className="max-w-full rounded-xl border border-line-1 object-contain"
      />
    </div>
  );
}

export function FileScreen({ filePath }: { filePath?: string | undefined } = {}) {
  const s = useStore();
  const reference = filePath ?? s.file ?? "";
  const hash = reference.indexOf("#");
  const path = hash < 0 ? reference : reference.slice(0, hash);
  const resource = s.contextResources.find((entry) => entry.path === path);
  const canvas = resource?.kind === "canvas" || isCanvasPath(path);
  const name = path.split("/").pop() ?? "";
  const title = resource?.title ?? (canvas ? name.replace(/\.excalidraw\.json$/i, "") : name);
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const registeredImage = resource?.kind === "image";
  const externalPreview = hasExternalPreview(resource);
  const [componentView, setComponentView] = useState<"preview" | "source">("preview");
  const showingExternalPreview = externalPreview && componentView === "preview";
  const showingPreview = showingExternalPreview;
  // the canvas reads its own scene; a registered image is fetched as an asset
  const file = useFileContentQuery(
    registeredImage || showingPreview || canvas ? null : path || null,
  );
  const content = file.data ?? "";
  const readError = file.error instanceof Error ? file.error.message : null;
  const markdown = isMarkdown(ext);
  const readOnly = resource !== undefined && !WRITABLE_KINDS.has(resource.kind);
  const save = useFileSave(path);

  const [editing, setEditing] = useState(false);
  useEffect(() => {
    setEditing(false);
    setComponentView("preview");
  }, [path]);

  if (!reference) return null;

  // a text document someone can write to
  const document = !readOnly && !canvas;

  return (
    <div className="flex h-full flex-col">
      {externalPreview && !showingPreview ? (
        <div className="flex shrink-0 px-5 pt-3">
          <Button variant="ghost" size="xs" onClick={() => setComponentView("preview")}>
            <IconArrowLeft size={14} /> {msg("返回组件预览")}
          </Button>
        </div>
      ) : document && !markdown ? (
        <div className="flex shrink-0 justify-end px-5 pt-3">
          <Segment
            value={editing ? "edit" : "read"}
            onChange={(v) => setEditing(v === "edit")}
            items={[
              { value: "read", label: msg("预览") },
              { value: "edit", label: msg("编辑") },
            ]}
          />
        </div>
      ) : null}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={path}
          className="min-h-0 flex-1"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
        >
          {showingExternalPreview && resource ? (
            <ExternalPagePreview
              key={path}
              resource={resource}
              repoRoot={s.project?.repoRoot ?? ""}
              onShowSource={() => setComponentView("source")}
            />
          ) : registeredImage ? (
            <div className="h-full overflow-auto px-5 pb-10">
              <ContextImage path={path} title={title} />
            </div>
          ) : canvas ? (
            <Suspense
              fallback={
                <div className="px-10 pt-6 text-[12.5px] text-text-3">{msg("读取中…")}</div>
              }
            >
              <CanvasFile
                key={path}
                path={path}
                save={save}
                saveWord={false}
                // a canvas that fills the screen has its own title row and a way back
                {...(filePath === undefined ? { title, onBack: s.close } : {})}
              />
            </Suspense>
          ) : file.isPending ? (
            <div className="px-10 pt-6 text-[12.5px] text-text-3">{msg("读取中…")}</div>
          ) : (
            <Document
              path={path}
              ext={ext}
              content={content}
              readError={readError}
              editing={document && editing}
              save={save}
              notesOpen={false}
              annotationsEnabled={false}
              onOpenLink={(href) => s.openFile(resolveLink(path, href))}
              readImage={async (src) =>
                /^(?:https?:|data:image\/|blob:)/i.test(src)
                  ? src
                  : s.readContextAsset(
                      resolveLink(path, decodeURIComponent(src.split(/[?#]/, 1)[0]!)),
                    )
              }
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
