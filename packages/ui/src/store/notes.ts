import type {
  Host,
  ImportedProjectMaterial,
  PickedPdfMaterial,
  ProjectMaterialImportInput,
  ProjectNote,
} from "@align/contracts";
import { materialSourceMarker, projectMaterialSource } from "@align/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { useHost } from "../host/context.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "./context.js";

const empty: readonly ProjectNote[] = [];
const noteKey = (root: string, path?: string) => ["files", "notes", root, ...(path ? [path] : [])];
const unsupported = () => new Error(msg("当前版本不支持笔记和画布保存"));

export function materialImportError(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  if (/MATERIAL_URL_INVALID/.test(reason)) return msg("请输入有效的 http(s) 网页地址。");
  if (/MATERIAL_URL_PRIVATE/.test(reason)) return msg("不能导入本机或内网地址。");
  if (/MATERIAL_HTTP_404/.test(reason)) return msg("网页返回 404，地址可能已失效或仓库已删除。");
  if (/MATERIAL_HTTP_401|MATERIAL_HTTP_403/.test(reason))
    return msg("网页需要登录或拒绝访问，请换一个公开地址。");
  if (/MATERIAL_URL_UNREACHABLE|MATERIAL_HTTP_/.test(reason))
    return msg("网页无法访问，请检查地址后重试。");
  if (/MATERIAL_REDIRECT_INVALID/.test(reason)) return msg("网页重定向过多或地址无效。");
  if (/MATERIAL_WEB_TYPE_UNSUPPORTED/.test(reason)) return msg("这个地址不是可导入的网页。");
  if (/MATERIAL_WEB_TOO_LARGE|MATERIAL_EXTRACTED_TEXT_TOO_LARGE/.test(reason))
    return msg("材料内容超过大小限制。");
  if (/MATERIAL_PDF_TOO_LARGE/.test(reason)) return msg("PDF 超过 15 MB，无法导入。");
  if (/MATERIAL_PDF_TOO_MANY_PAGES/.test(reason)) return msg("PDF 页数过多，无法导入。");
  if (/MATERIAL_PDF_NO_EXTRACTABLE_TEXT/.test(reason))
    return msg("没有可提取的正文；扫描版 PDF 暂不支持 OCR。");
  if (/MATERIAL_NO_EXTRACTABLE_TEXT/.test(reason)) return msg("网页没有可提取的正文。");
  if (/MATERIAL_PDF_INVALID|MATERIAL_PDF_PARSE_FAILED/.test(reason))
    return msg("PDF 无法读取，请选择有效且未损坏的文件。");
  if (/MATERIAL_READBACK_FAILED/.test(reason)) return msg("导入结果无法确认，请重试。");
  return reason;
}

/** Notes are files, separate from registered materials and from the work tree. */
export function useNotes() {
  const host = useHost();
  const root = useStore().project?.repoRoot ?? "";
  const rootRef = useRef(root);
  rootRef.current = root;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: noteKey(root),
    queryFn: () =>
      host.listProjectNotes ? host.listProjectNotes(root) : Promise.reject(unsupported()),
    enabled: Boolean(root),
  });
  const create = useCallback(
    async (content = ""): Promise<ProjectNote> => {
      if (!host.writeProjectContent || !host.readProjectContent || !host.listProjectNotes)
        throw unsupported();
      const currentRoot = rootRef.current;
      if (!currentRoot) throw new Error(msg("项目或工作已切换"));
      const id = crypto.randomUUID();
      const path = `.work/notes/${id}.md`;
      await host.writeProjectContent(path, content, currentRoot, null);
      if ((await host.readProjectContent(path, currentRoot)) !== content)
        throw new Error(msg("笔记保存后内容已变化，请重新打开核对"));
      const notes = await host.listProjectNotes(currentRoot);
      const note = notes.find((item) => item.path === path);
      if (!note) throw new Error(msg("笔记保存后内容已变化，请重新打开核对"));
      client.setQueryData(noteKey(currentRoot), notes);
      return note;
    },
    [host, client],
  );
  const createCanvas = useCallback(
    async (title: string): Promise<ProjectNote> => {
      if (!host.createProjectCanvas) throw unsupported();
      const currentRoot = rootRef.current;
      if (!currentRoot) throw new Error(msg("项目或工作已切换"));
      const note = await host.createProjectCanvas(title, currentRoot);
      await client.invalidateQueries({ queryKey: noteKey(currentRoot) });
      return note;
    },
    [host, client],
  );
  const rename = useCallback(
    async (note: ProjectNote, title: string): Promise<void> => {
      if (!host.renameProjectNote) throw unsupported();
      const currentRoot = rootRef.current;
      if (!currentRoot) throw new Error(msg("项目或工作已切换"));
      await host.renameProjectNote(note.id, title, currentRoot);
      await client.invalidateQueries({ queryKey: noteKey(currentRoot) });
    },
    [host, client],
  );
  const remove = useCallback(
    async (note: ProjectNote): Promise<void> => {
      if (!host.deleteProjectNote) throw unsupported();
      const currentRoot = rootRef.current;
      if (!currentRoot) throw new Error(msg("项目或工作已切换"));
      await host.deleteProjectNote(note.id, currentRoot);
      await client.invalidateQueries({ queryKey: noteKey(currentRoot) });
    },
    [host, client],
  );
  const importMaterial = useCallback(
    async (input: ProjectMaterialImportInput): Promise<ImportedProjectMaterial> => {
      if (!host.importProjectMaterial || !host.listProjectNotes)
        throw new Error(msg("当前 Host 还不能导入网页或 PDF。"));
      const currentRoot = rootRef.current;
      if (!currentRoot) throw new Error(msg("项目或工作已切换"));
      const result = await host.importProjectMaterial(input, currentRoot);
      const notes = await host.listProjectNotes(currentRoot);
      const readback = notes.find((item) => item.id === result.note.id);
      if (
        !readback?.material ||
        readback.material.sourceHash !== result.source.sourceHash ||
        result.version.ref.kind !== "note" ||
        result.version.ref.id !== result.note.id
      )
        throw new Error(msg("导入结果无法确认，请重试。"));
      client.setQueryData(noteKey(currentRoot), notes);
      return { ...result, note: readback };
    },
    [host, client],
  );
  const pickPdf = useCallback(async (): Promise<PickedPdfMaterial | null> => {
    if (!host.pickPdfMaterial) throw new Error(msg("请在桌面端选择 PDF。"));
    return host.pickPdfMaterial();
  }, [host]);
  return {
    notes: query.data ?? empty,
    loading: query.isPending,
    error: query.error,
    create,
    createCanvas,
    canCreateCanvas: Boolean(host.createProjectCanvas),
    rename,
    remove,
    importWeb: (url: string) => importMaterial({ kind: "web", url }),
    importPdf: (file: PickedPdfMaterial) => importMaterial({ kind: "pdf", ...file }),
    canPickPdf: Boolean(host.pickPdfMaterial),
    pickPdf,
    refresh: query.refetch,
  };
}

/** Reusable by note cards and work bodies; only image bytes go through this capability. */
export function useProjectImages() {
  const host = useHost();
  const root = useStore().project?.repoRoot ?? "";
  const uploadImage = useCallback(
    async (file: File): Promise<string> => {
      if (!host.addProjectImage) throw unsupported();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error(msg("图片读取失败")));
        reader.readAsDataURL(file);
      });
      return (await host.addProjectImage({ dataUrl }, root)).path;
    },
    [host, root],
  );
  const readImage = useCallback(
    async (path: string): Promise<string> => {
      const normalized = path.startsWith("../assets/") ? `.work/${path.slice(3)}` : path;
      if (!normalized.startsWith(".work/assets/")) return path;
      if (!host.readProjectImage) throw unsupported();
      return host.readProjectImage(normalized, root);
    },
    [host, root],
  );
  return { uploadImage, readImage };
}

interface NoteSnapshot {
  value: string | null;
  state: "clean" | "dirty" | "saving" | "saved";
  conflict: boolean;
  error: string | null;
}
const sessions = new WeakMap<Host, Map<string, NoteSession>>();

function retainMaterialSource(value: string, persisted: string | null): string {
  const source = persisted ? projectMaterialSource(persisted) : undefined;
  if (!source || projectMaterialSource(value)) return value;
  const clean = value.replace(/^<!-- align-material:\{[^\n]+\} -->\s*$/gm, "").trim();
  const line = clean.indexOf("\n");
  return line < 0
    ? `${clean}\n\n${materialSourceMarker(source)}\n`
    : `${clean.slice(0, line)}\n\n${materialSourceMarker(source)}\n${clean.slice(line)}`;
}

/** Retain unsaved drafts across navigation. The project and file are captured for every write. */
class NoteSession {
  snapshot: NoteSnapshot = { value: null, state: "clean", conflict: false, error: null };
  private base: string | null = null;
  private loaded = false;
  private revision = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active: Promise<void> | null = null;
  private writing: string | undefined;
  private listeners = new Set<() => void>();
  constructor(
    private host: Host,
    private root: string,
    private path: string,
    private release: () => void,
  ) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private update(patch: Partial<NoteSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
    if (
      !this.listeners.size &&
      !this.active &&
      this.snapshot.value === this.base &&
      !this.snapshot.error &&
      !this.snapshot.conflict
    )
      this.release();
  }
  observe = (content: string | null) => {
    if (this.loaded && (content === this.base || content === this.writing)) return;
    const dirty = this.loaded && this.snapshot.value !== this.base;
    this.base = content;
    this.loaded = true;
    if (content === null) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.update({
        conflict: this.snapshot.value !== null,
        error: msg("笔记已不存在，本地草稿仍保留。"),
      });
    } else if (dirty && content !== this.snapshot.value) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.update({ conflict: true, state: "dirty" });
    } else this.update({ value: content, state: "clean", conflict: false, error: null });
  };
  change = (value: string) => {
    value = retainMaterialSource(value, this.base);
    this.revision++;
    clearTimeout(this.timer);
    this.update({ value, state: value === this.base ? "clean" : "dirty", error: null });
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, 800);
  };
  save = () => {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.update({ error: null });
    this.flush();
  };
  private flush = () => {
    if (
      this.active ||
      this.snapshot.conflict ||
      !this.loaded ||
      this.snapshot.value === null ||
      this.snapshot.value === this.base
    )
      return;
    const text = this.snapshot.value;
    const expected = this.base;
    this.writing = text;
    this.update({ state: "saving", error: null });
    this.active = (async () => {
      try {
        if (!this.host.writeProjectContent || !this.host.readProjectContent) throw unsupported();
        await this.host.writeProjectContent(this.path, text, this.root, expected);
        const actual = await this.host.readProjectContent(this.path, this.root);
        this.base = actual;
        if (actual !== text) this.update({ conflict: true, state: "dirty" });
        else this.update({ state: this.snapshot.value === text ? "saved" : "dirty" });
      } catch (error) {
        if (error instanceof Error && error.message.includes("PROJECT_CONTENT_CONFLICT")) {
          this.update({ conflict: true, state: "dirty" });
          try {
            this.base = await this.host.readProjectContent!(this.path, this.root);
          } catch {
            /* keep the original base until the project can be read */
          }
        } else
          this.update({
            state: "dirty",
            error: error instanceof Error ? error.message : String(error),
          });
      }
    })().finally(() => {
      this.active = null;
      this.writing = undefined;
      if (
        !this.timer &&
        !this.snapshot.error &&
        !this.snapshot.conflict &&
        this.snapshot.value !== this.base
      )
        this.flush();
      this.update({});
    });
  };
  reload = async () => {
    clearTimeout(this.timer);
    this.timer = undefined;
    const revision = ++this.revision;
    await this.active;
    try {
      if (!this.host.readProjectContent) throw unsupported();
      const content = await this.host.readProjectContent(this.path, this.root);
      if (revision !== this.revision) return;
      if (content === null) throw new Error(msg("笔记已不存在，本地草稿仍保留。"));
      this.base = content;
      this.loaded = true;
      this.update({ value: content, state: "clean", error: null, conflict: false });
    } catch (error) {
      this.update({ error: error instanceof Error ? error.message : String(error) });
    }
  };
  keepLocal = () => {
    this.update({ conflict: false });
    this.save();
  };
  leave = () => {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.snapshot.error) this.flush();
    this.update({});
  };
  ensureSaved = async () => {
    if (!this.loaded && this.snapshot.value === null) return;
    this.save();
    while (this.active) await this.active;
    if (this.snapshot.error || this.snapshot.conflict || this.snapshot.value !== this.base)
      throw new Error(this.snapshot.error ?? msg("请先保存材料或解决保存冲突。"));
  };
}

/** A question uses the persisted note that is also visible in an open editor. */
export async function saveNoteInputs(
  host: Host,
  root: string,
  ids: readonly string[],
): Promise<void> {
  for (const id of ids)
    await sessions.get(host)?.get(`${root}\n.work/notes/${id}.md`)?.ensureSaved();
}

/** The same session backs the notes page and a note expanded on the canvas. */
export function useNoteEditor(path: string) {
  const host = useHost();
  const root = useStore().project?.repoRoot ?? "";
  const images = useProjectImages();
  const session = useMemo(() => {
    let byPath = sessions.get(host);
    if (!byPath) {
      byPath = new Map();
      sessions.set(host, byPath);
    }
    const key = `${root}\n${path}`;
    let current = byPath.get(key);
    if (!current) {
      current = new NoteSession(host, root, path, () => byPath!.delete(key));
      byPath.set(key, current);
    }
    return current;
  }, [host, root, path]);
  const query = useQuery({
    queryKey: noteKey(root, path),
    queryFn: () =>
      host.readProjectContent ? host.readProjectContent(path, root) : Promise.reject(unsupported()),
    enabled: Boolean(root && path),
  });
  useEffect(() => {
    if (query.data !== undefined) session.observe(query.data);
  }, [session, query.data]);
  useEffect(() => () => session.leave(), [session]);
  const snapshot = useSyncExternalStore(
    session.subscribe,
    () => session.snapshot,
    () => session.snapshot,
  );
  useEffect(() => {
    if (snapshot.value === null || snapshot.state === "clean" || snapshot.state === "saved") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [snapshot.state, snapshot.value]);
  return {
    ...snapshot,
    error: snapshot.error ?? (query.error ? String(query.error) : null),
    change: session.change,
    save: session.save,
    reload: session.reload,
    keepLocal: session.keepLocal,
    uploadImage: async (file: File) =>
      (await images.uploadImage(file)).replace(/^\.work\/assets\//, "../assets/"),
    readImage: images.readImage,
  };
}
