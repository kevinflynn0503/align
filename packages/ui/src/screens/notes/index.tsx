import {
  MAX_IMPORTED_MATERIAL_BYTES,
  projectMaterialBody,
  type PickedPdfMaterial,
  type ProjectMaterialSource,
  type ProjectNote,
} from "@align/contracts";
import { Menu, Modal } from "@mantine/core";
import {
  IconBrush,
  IconFileText,
  IconFileTypePdf,
  IconGlobe,
  IconPencil,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

import { ConfirmModal } from "../../components/confirm-modal.js";
import { CreateMenu, type CreateChoice } from "../../components/create-menu.js";
import { MarkdownEditor } from "../../components/editor/index.js";
import { ManagedRow } from "../../components/managed-row.js";
import { Button } from "../../components/primitives.js";
import { cn } from "../../lib/cn.js";
import { Header } from "../../shell/TopBar.js";
import { currentLang, msg } from "../../lib/i18n.js";
import { materialImportError, useNoteEditor, useNotes, useStore } from "../../store.js";
import { useFileSave } from "../files/save.js";

// Excalidraw is its own chunk, fetched the first time a canvas is opened.
const CanvasFile = lazy(() =>
  import("../canvas/free/index.js").then((module) => ({ default: module.CanvasFile })),
);

type ImportAttempt = { kind: "web"; url: string } | { kind: "pdf"; file: PickedPdfMaterial };

export function NotesScreen() {
  const s = useStore();
  // A project switch creates a new selection; pending drafts stay in the project-scoped store.
  return <ProjectNotes key={s.project?.repoRoot} />;
}

function ProjectNotes() {
  const s = useStore();
  const data = useNotes();
  const [selected, setSelected] = useState<string | null>(
    s.file?.startsWith(".work/notes/") ? s.file : null,
  );
  const [fresh, setFresh] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [webUrl, setWebUrl] = useState("");
  const [webOpen, setWebOpen] = useState(false);
  const [importing, setImporting] = useState<ImportAttempt["kind"] | null>(null);
  const [lastAttempt, setLastAttempt] = useState<ImportAttempt | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ProjectNote | null>(null);
  const root = s.project?.repoRoot;
  const mounted = useRef(true);
  const pdfInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // A canvas fills the screen, so it is only ever opened on purpose, never by default.
  const firstDocument = data.notes.find((item) => item.kind !== "canvas");
  const activePath = selected ?? firstDocument?.path;
  useEffect(() => {
    if (!selected && firstDocument) setSelected(firstDocument.path);
  }, [selected, firstDocument]);
  useEffect(() => {
    if (s.file?.startsWith(".work/notes/")) setSelected(s.file);
  }, [s.file]);
  const create = async (kind: "document" | "canvas") => {
    setCreating(true);
    setError(null);
    try {
      const created =
        kind === "canvas" ? await data.createCanvas(msg("未命名画布")) : await data.create();
      if (!mounted.current) return;
      setSelected(created.path);
      setFresh(kind === "document" ? created.path : null);
      s.navigate({ file: created.path }, { replace: true });
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (mounted.current) setCreating(false);
    }
  };
  const importAttempt = async (attempt: ImportAttempt) => {
    setImporting(attempt.kind);
    setLastAttempt(attempt);
    setError(null);
    try {
      const imported =
        attempt.kind === "web"
          ? await data.importWeb(attempt.url)
          : await data.importPdf(attempt.file);
      if (!mounted.current) return;
      if (attempt.kind === "web") setWebOpen(false);
      setSelected(imported.note.path);
      setFresh(null);
      s.navigate({ file: imported.note.path }, { replace: true });
    } catch (failure) {
      if (mounted.current) setError(materialImportError(failure));
    } finally {
      if (mounted.current) setImporting(null);
    }
  };
  const pickPdf = async () => {
    setImporting("pdf");
    setError(null);
    try {
      const file = await data.pickPdf();
      if (!file || !mounted.current) return;
      await importAttempt({ kind: "pdf", file });
    } catch (failure) {
      if (mounted.current) setError(materialImportError(failure));
    } finally {
      if (mounted.current) setImporting(null);
    }
  };
  const readBrowserPdf = async (file: File) => {
    if (file.size <= 0 || file.size > MAX_IMPORTED_MATERIAL_BYTES || !/\.pdf$/i.test(file.name))
      throw new Error(
        file.size > MAX_IMPORTED_MATERIAL_BYTES ? "MATERIAL_PDF_TOO_LARGE" : "MATERIAL_PDF_INVALID",
      );
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 32_768)
      binary += String.fromCharCode(...bytes.slice(offset, offset + 32_768));
    const dataBase64 = btoa(binary);
    await importAttempt({ kind: "pdf", file: { name: file.name, dataBase64 } });
  };
  const rename = async (note: ProjectNote, title: string) => {
    setRenaming(null);
    setError(null);
    try {
      await data.rename(note, title);
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const remove = async (note: ProjectNote) => {
    setError(null);
    try {
      await data.remove(note);
      if (!mounted.current) return;
      // The open note is gone: the list is what is left to show.
      if (activePath === note.path) {
        setSelected(null);
        setFresh(null);
        s.navigate({ file: null }, { replace: true });
      }
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const activeNote = data.notes.find((item) => item.path === activePath);
  const closeCanvas = () => {
    setSelected(null);
    setFresh(null);
    s.navigate({ file: null }, { replace: true });
  };
  const newChoices: CreateChoice[] = [
    {
      id: "document",
      label: msg("文档"),
      icon: <IconFileText size={14} />,
      isDefault: true,
      onSelect: () => void create("document"),
    },
    ...(data.canCreateCanvas
      ? [
          {
            id: "canvas",
            label: msg("画布"),
            icon: <IconBrush size={14} />,
            onSelect: () => void create("canvas"),
          },
        ]
      : []),
  ];
  const newDisabled = creating || Boolean(importing) || !root;
  if (activeNote?.kind === "canvas")
    return (
      <CanvasNote
        key={activeNote.path}
        path={activeNote.path}
        title={activeNote.title}
        onBack={closeCanvas}
      />
    );
  return (
    <div className="flex h-full min-w-0 flex-col">
      {/* Every screen opens with its title row; it is also where the window controls sit when the sidebar is away. */}
      <Header title={msg("笔记")} />
      <Modal
        opened={webOpen}
        onClose={() => !importing && setWebOpen(false)}
        title={msg("导入网页")}
        centered
        size="sm"
        closeButtonProps={{ "aria-label": msg("关闭") }}
      >
        <form
          className="flex min-w-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (webUrl.trim()) void importAttempt({ kind: "web", url: webUrl.trim() });
          }}
        >
          <label className="w-full min-w-0 text-[12.5px] text-text-2" htmlFor="material-url">
            <span className="block truncate">{msg("网页地址")}</span>
            <input
              id="material-url"
              data-autofocus
              type="url"
              required
              disabled={!root || Boolean(importing)}
              value={webUrl}
              onChange={(event) => setWebUrl(event.currentTarget.value)}
              placeholder="https://example.com/article"
              className="mt-2 h-(--row) w-full rounded-md border border-line-1 bg-panel px-3 text-[12.5px]"
            />
          </label>
          {error && (
            <p role="alert" className="text-[12.5px] text-red">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button disabled={Boolean(importing)} onClick={() => setWebOpen(false)}>
              {msg("取消")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={importing === "web"}
              disabled={!root || !webUrl.trim()}
            >
              {importing === "web" ? msg("处理中…") : msg("导入")}
            </Button>
          </div>
        </form>
      </Modal>
      {!webOpen && (error || data.error) && (
        <p role="alert" className="px-5 pb-3 text-[12.5px] text-red">
          {error ?? String(data.error)}{" "}
          <Button size="xs" onClick={() => void data.refresh()}>
            {msg("重试")}
          </Button>
          {error && lastAttempt && (
            <Button size="xs" onClick={() => void importAttempt(lastAttempt)}>
              {msg("重试导入")}
            </Button>
          )}
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label={msg("笔记列表")}
          className="flex w-60 min-w-0 shrink-0 flex-col border-r border-line-1 max-md:w-44"
        >
          <div className="flex shrink-0 flex-col gap-1 px-3 py-3">
            <CreateMenu
              choices={newChoices}
              width={200}
              trigger={
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  className="mb-1"
                  classNames={{ inner: "justify-start", label: "min-w-0 truncate" }}
                  leftSection={<IconPlus size={16} aria-hidden />}
                  disabled={newDisabled}
                >
                  {msg("新建")}
                </Button>
              }
            />
            <Button
              variant="ghost"
              size="md"
              fullWidth
              classNames={{ inner: "justify-start", label: "min-w-0 truncate" }}
              leftSection={<IconGlobe size={16} aria-hidden />}
              disabled={Boolean(importing) || !root}
              onClick={() => {
                setError(null);
                setWebOpen(true);
              }}
            >
              {msg("导入网页")}
            </Button>
            <Button
              variant="ghost"
              size="md"
              fullWidth
              classNames={{ inner: "justify-start", label: "min-w-0 truncate" }}
              leftSection={<IconFileTypePdf size={16} aria-hidden />}
              disabled={Boolean(importing) || !root}
              onClick={() => (data.canPickPdf ? void pickPdf() : pdfInput.current?.click())}
            >
              {importing === "pdf" ? msg("处理中…") : msg("导入 PDF")}
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-line-1 px-2 py-3">
            {data.loading && (
              <p role="status" className="px-2 text-[12.5px] text-text-3">
                {msg("加载中…")}
              </p>
            )}
            {data.notes.map((item) => (
              <ManagedRow
                key={item.id}
                name={
                  item.title || (item.kind === "canvas" ? msg("未命名画布") : msg("未命名笔记"))
                }
                renaming={renaming === item.id}
                onRename={(title) => void rename(item, title)}
                onCancelRename={() => setRenaming(null)}
                menu={
                  <>
                    <Menu.Item
                      leftSection={<IconPencil size={14} />}
                      onClick={() => setRenaming(item.id)}
                    >
                      {msg("重命名")}
                    </Menu.Item>
                    <Menu.Item
                      color="red"
                      leftSection={<IconTrash size={14} />}
                      onClick={() => setDeleting(item)}
                    >
                      {msg("删除")}
                    </Menu.Item>
                  </>
                }
              >
                <button
                  type="button"
                  aria-current={activePath === item.path ? "page" : undefined}
                  onClick={() => {
                    setSelected(item.path);
                    setFresh(null);
                    s.navigate({ file: item.path }, { replace: true });
                  }}
                  className={cn(
                    "flex h-(--row) w-full min-w-0 items-center gap-2 rounded-md pl-2 pr-8 text-left text-[12.5px] hover:bg-hover",
                    activePath === item.path && "bg-tint-purple",
                  )}
                >
                  <span className="shrink-0 text-text-3" aria-hidden>
                    {item.kind === "canvas" ? <IconBrush size={14} /> : <IconFileText size={14} />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-text-1">
                    {item.title || (item.kind === "canvas" ? msg("未命名画布") : msg("未命名笔记"))}
                  </span>
                  <time
                    dateTime={item.updatedAt}
                    title={new Date(item.updatedAt).toLocaleString()}
                    className="min-w-0 shrink-0 truncate text-[11px] text-text-3"
                  >
                    {new Date(item.updatedAt).toDateString() === new Date().toDateString()
                      ? new Date(item.updatedAt).toLocaleTimeString(undefined, {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : new Date(item.updatedAt).toLocaleDateString(undefined, {
                          month: "numeric",
                          day: "numeric",
                        })}
                  </time>
                </button>
              </ManagedRow>
            ))}
          </div>
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto px-8 py-6 max-md:px-5">
          {activePath ? (
            <NoteContent
              key={activePath}
              path={activePath}
              {...(activeNote?.material ? { material: activeNote.material } : {})}
              autoFocus={fresh === activePath}
            />
          ) : (
            !data.loading && (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 text-center">
                <p className="text-[13px] font-medium text-text-1">{msg("还没有笔记")}</p>
                <p className="max-w-[320px] text-[12.5px] text-text-3">
                  {msg("随手记下想法，也可以直接粘贴图片。")}
                </p>
                <CreateMenu
                  choices={newChoices}
                  width={200}
                  trigger={
                    <Button
                      variant="primary"
                      size="md"
                      leftSection={<IconPlus size={16} aria-hidden />}
                      disabled={newDisabled}
                    >
                      {msg("新建")}
                    </Button>
                  }
                />
                <p className="text-[12px] text-text-3">{msg("也可以导入网页、PDF。")}</p>
              </div>
            )
          )}
        </div>
      </div>
      <ConfirmModal
        opened={deleting !== null}
        title={deleting?.kind === "canvas" ? msg("删除画布") : msg("删除笔记")}
        confirmLabel={msg("删除")}
        onConfirm={() => deleting && void remove(deleting)}
        onClose={() => setDeleting(null)}
      >
        {deleting?.kind === "canvas" ? (
          <>
            <p>{msg("将删除画布「{0}」及其中的内容。", deleting.title || msg("未命名画布"))}</p>
            <p>{msg("此操作无法撤销。")}</p>
          </>
        ) : (
          <>
            <p>{msg("将删除笔记「{0}」。", deleting?.title || msg("未命名笔记"))}</p>
            <p>{msg("删除前会保留当前内容的一个版本。")}</p>
          </>
        )}
      </ConfirmModal>
      <input
        ref={pdfInput}
        type="file"
        accept="application/pdf,.pdf"
        aria-label={msg("选择本地 PDF")}
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          setImporting("pdf");
          setError(null);
          void readBrowserPdf(file)
            .catch((failure) => mounted.current && setError(materialImportError(failure)))
            .finally(() => mounted.current && setImporting(null));
        }}
      />
    </div>
  );
}

/** A hand-drawn canvas is a screen of its own: title row, a way back, and Esc to leave. */
function CanvasNote({ path, title, onBack }: { path: string; title: string; onBack: () => void }) {
  const save = useFileSave(path);
  return (
    <div className="h-full min-w-0">
      <Suspense
        fallback={
          <>
            <Header title={title || msg("未命名画布")} />
            <div className="px-10 pt-6 text-[12.5px] text-text-3">{msg("读取中…")}</div>
          </>
        }
      >
        <CanvasFile
          path={path}
          save={save}
          title={title}
          onBack={onBack}
          backLabel={msg("返回笔记列表")}
        />
      </Suspense>
    </div>
  );
}

export function NoteContent({
  path,
  material,
  autoFocus = false,
}: {
  path: string;
  material?: ProjectMaterialSource;
  autoFocus?: boolean;
}) {
  const s = useStore();
  const note = useNoteEditor(path);
  return (
    <section className="mx-auto max-w-[680px] min-w-0">
      {material && (
        <div className="mb-3 rounded-md bg-block px-3 py-2 text-[11.5px] leading-relaxed text-text-2">
          <p className="min-w-0 truncate">
            {msg("来源：{0}", material.kind === "web" ? material.finalUrl : material.source)}
          </p>
          <p className="min-w-0 truncate text-text-3" title={material.sourceHash}>
            {msg(
              "导入于 {0} · 原始版本已保留",
              new Date(material.importedAt).toLocaleString(
                currentLang() === "zh" ? "zh-CN" : "en-US",
                {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                },
              ),
            )}
          </p>
        </div>
      )}
      {note.conflict && (
        <div className="mb-4 rounded-md bg-tint-amber p-3 text-[12.5px] text-text-2">
          <p role="status">{msg("文件有外部更新，本地草稿已保留，自动保存已暂停。")}</p>
          <div className="mt-2 flex gap-2">
            <Button size="xs" onClick={() => void note.reload()}>
              {msg("载入文件当前内容")}
            </Button>
            <Button size="xs" onClick={note.keepLocal}>
              {msg("保存本地版本")}
            </Button>
          </div>
        </div>
      )}
      {note.error && (
        <p role="alert" className="mb-3 text-[12.5px] text-red">
          {msg("保存或读取失败，草稿仍保留：{0}", note.error)}{" "}
          <Button size="xs" onClick={note.value === null ? () => void note.reload() : note.save}>
            {msg("重试")}
          </Button>
        </p>
      )}
      {note.value === null ? (
        !note.error && (
          <p role="status" className="text-[12.5px] text-text-3">
            {msg("加载中…")}
          </p>
        )
      ) : (
        <MarkdownEditor
          path={path}
          label={msg("笔记正文")}
          value={material ? projectMaterialBody(note.value) : note.value}
          quotes={[]}
          autoFocus={autoFocus}
          onChange={note.change}
          onSave={(value) => {
            note.change(value);
            note.save();
          }}
          onSelect={() => {}}
          onOpenFile={(href) => s.openFile(href, { newTab: true })}
          onUpload={note.uploadImage}
          readImage={note.readImage}
        />
      )}
    </section>
  );
}
