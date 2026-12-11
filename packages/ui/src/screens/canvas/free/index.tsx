import "./assets.js";
import { CaptureUpdateAction, Excalidraw, getSceneVersion, restore } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { RestoredDataState } from "@excalidraw/excalidraw/data/restore";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import { IconArrowLeft, IconLayoutGridAdd, IconPlayerPlay } from "@tabler/icons-react";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button, IconButton } from "../../../components/primitives.js";
import { msg, useLang } from "../../../lib/i18n.js";
import { useThemeMode } from "../../../lib/theme-mode.js";
import { Header } from "../../../shell/TopBar.js";
import { useFileContentQuery } from "../../../store.js";
import { type FileSave, useFileSave } from "../../files/save.js";

import { PrototypeControls, PROTOTYPE_SIDEBAR } from "./controls.js";
import { pageLinkTarget, prototypePages } from "./page-links.js";
import {
  PrototypePageLinkButton,
  PrototypePageLinkEditor,
  PrototypePresentationBar,
} from "./page-links-ui.js";
import { PROTOTYPE_DRAWING_DEFAULTS } from "./presets.js";
import { PrototypeImageExport } from "./image-export.js";
import { acceptsDisk, parseScene, serializeScene } from "./scene.js";
import "./prototype.css";

/*
 * The prototype surface: Excalidraw over one registered
 * `.work/canvas/*.excalidraw.json`. Reading, writing, receipts and conflicts go
 * through the same save session as a Markdown document, so a canvas is saved
 * the way prose is — a pause after the last stroke writes the file, the write
 * is read back before it counts, an older receipt never overwrites a newer
 * drawing, and a failed write keeps the drawing here until it can be retried.
 *
 * What comes back from disk is compared as file text, never as editor state:
 * `serializeScene` is deterministic, so "did anything change" is one string
 * comparison, and an external edit reaches the canvas only when nothing here is
 * waiting to be written.
 */

/** Everything about the file the canvas needs to keep in sync with the disk. */
interface Loaded {
  restored: RestoredDataState;
  /** What the canvas will report for this scene once it shows it. */
  baseline: string;
}

function load(text: string): Loaded {
  const restored = restore(parseScene(text), null, null);
  return {
    restored,
    baseline: serializeScene(restored.elements, restored.appState, restored.files),
  };
}

/** Whether keys typed at `target` belong to a text field, not to the canvas. */
function isTyping(target: HTMLElement): boolean {
  return (
    target.isContentEditable ||
    target.tagName === "TEXTAREA" ||
    (target.tagName === "INPUT" &&
      !["radio", "checkbox", "button", "range"].includes((target as HTMLInputElement).type))
  );
}

/** The appState a file carries, out of the complete one `restore` fills in. */
function drawingState(appState: RestoredDataState["appState"]) {
  const { viewBackgroundColor, gridSize, gridStep, gridModeEnabled } = appState;
  return { viewBackgroundColor, gridSize, gridStep, gridModeEnabled };
}

/** Cheap change detection, so a scroll or a selection never serialises the scene. */
function signature(
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
): string {
  const { viewBackgroundColor, gridSize, gridStep, gridModeEnabled } = appState;
  return [
    getSceneVersion(elements),
    elements.length,
    Object.keys(files).length,
    viewBackgroundColor,
    gridSize,
    gridStep,
    gridModeEnabled,
  ].join("\u0000");
}

const UI_OPTIONS = {
  canvasActions: {
    // the file is the one registered in context.yaml, and saving is continuous
    loadScene: false,
    saveToActiveFile: false,
    export: false as const,
    // the canvas follows the application's theme
    toggleTheme: false,
    changeViewBackgroundColor: true,
    clearCanvas: true,
    saveAsImage: false,
  },
  tools: { image: true },
};

/** The canvas on its own save session: what a test or the dev page mounts. */
export function FreeCanvas({ path }: { path: string }) {
  const save = useFileSave(path);
  return <CanvasFile path={path} save={save} />;
}

/**
 * A caller can share its file save session. Routine saving stays quiet by
 * default; conflicts and failed writes remain actionable on the drawing.
 * `saveWord` lets a standalone consumer opt into progress text.
 */
export function CanvasFile({
  path,
  save,
  saveWord = false,
  title,
  onBack,
  backLabel,
}: {
  path: string;
  save: FileSave;
  saveWord?: boolean;
  /** With `onBack`: the name in the screen's own title row. */
  title?: string;
  backLabel?: string;
  /** Makes the canvas a screen of its own: a title row with a way back, and Esc leaves when nothing is selected. */
  onBack?: () => void;
}) {
  const file = useFileContentQuery(path);
  const content = file.data;
  const readError = file.error instanceof Error ? file.error.message : null;
  const workingText = save.workingCopy ?? content;
  const sceneError = useMemo(() => {
    if (workingText === undefined) return null;
    try {
      parseScene(workingText);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }, [workingText]);
  const observe = save.observe;
  useEffect(() => {
    if (content !== undefined && !readError) observe(content);
  }, [content, readError, observe]);

  let body;
  if (readError)
    body = (
      <p role="alert" className="px-5 py-4 text-[12.5px] text-red">
        {msg("读不到这个文件：{0}", readError)}
      </p>
    );
  else if (content === undefined)
    body = <div className="px-10 pt-6 text-[12.5px] text-text-3">{msg("读取中…")}</div>;
  else if (sceneError)
    body = (
      <p role="alert" className="px-5 py-4 text-[12.5px] text-red">
        {msg("这不是可以打开的 Excalidraw 场景文件：{0}", sceneError)}
      </p>
    );
  else
    // a draft that failed to write outlives a switch away from this canvas
    body = (
      <Canvas
        key={path}
        path={path}
        text={save.workingCopy ?? content}
        save={save}
        saveWord={saveWord}
        title={title}
        {...(onBack ? { onExit: onBack } : {})}
      />
    );
  if (!onBack) return body;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header
        title={title || msg("未命名画布")}
        lead={
          <IconButton label={backLabel ?? msg("返回")} onClick={onBack}>
            <IconArrowLeft size={16} aria-hidden />
          </IconButton>
        }
      />
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  );
}

function Canvas({
  path,
  text,
  save,
  saveWord,
  onExit,
  title,
}: {
  path: string;
  text: string;
  save: FileSave;
  saveWord: boolean;
  onExit?: () => void;
  title?: string | undefined;
}) {
  const { resolved } = useThemeMode();
  const { lang } = useLang();
  const [initial] = useState<{ loaded: Loaded | null; error: string | null }>(() => {
    try {
      return { loaded: load(text), error: null };
    } catch (error) {
      return { loaded: null, error: error instanceof Error ? error.message : String(error) };
    }
  });
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const [ready, setReady] = useState(false);
  const [imageExport, setImageExport] = useState(false);
  const [linkElement, setLinkElement] = useState<string | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [currentPageId, setCurrentPageId] = useState("");
  const [presentationNotice, setPresentationNotice] = useState<string | null>(null);
  const [sceneElements, setSceneElements] = useState<readonly ExcalidrawElement[]>(
    () => initial.loaded?.restored.elements.filter((element) => !element.isDeleted) ?? [],
  );
  const sceneVersion = useRef(-1);
  const initialized = useRef(false);
  /** The file text the canvas stands for, and what it says about itself. */
  const shown = useRef({ disk: text, baseline: initial.loaded?.baseline ?? text, signature: "" });
  const initialData = useMemo<ExcalidrawInitialDataState | null>(() => {
    const loaded = initial.loaded;
    return loaded
      ? {
          elements: loaded.restored.elements,
          appState: { ...drawingState(loaded.restored.appState), ...PROTOTYPE_DRAWING_DEFAULTS },
          files: loaded.restored.files,
          scrollToContent: true,
        }
      : null;
  }, [initial.loaded]);

  // Somebody else changed the file and nothing here is waiting to be written:
  // show theirs. While a draft is pending the session reports a conflict
  // instead, and the person decides (SaveLine below).
  const { workingCopy, state, conflict } = save;
  useEffect(() => {
    const excalidraw = api.current;
    if (!ready || !excalidraw || workingCopy === null) return;
    if (!acceptsDisk(workingCopy, shown.current.disk, { state, conflict })) return;
    let loaded: Loaded;
    try {
      loaded = load(workingCopy);
    } catch {
      return; // an unreadable version on disk replaces nothing here
    }
    shown.current = { disk: workingCopy, baseline: loaded.baseline, signature: "" };
    setSceneElements(loaded.restored.elements.filter((element) => !element.isDeleted));
    excalidraw.updateScene({
      elements: loaded.restored.elements,
      appState: drawingState(loaded.restored.appState),
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    excalidraw.addFiles(Object.values(loaded.restored.files));
  }, [ready, workingCopy, state, conflict]);

  const onChange = (
    elements: readonly ExcalidrawElement[],
    appState: AppState,
    files: BinaryFiles,
  ) => {
    // The API and toolbar arrive before the asynchronous initial scene. Only
    // the first loaded snapshot makes tools safe to use or external updates safe to apply.
    if (appState.isLoading) return;
    // Public state APIs route native help and library actions to local
    // help/components. This version has no override for the built-in help dialog.
    if (appState.openDialog?.name === "help" || appState.openSidebar?.name === "default") {
      api.current?.updateScene({
        appState: {
          openDialog: appState.openDialog?.name === "help" ? null : appState.openDialog,
          openSidebar: {
            name: PROTOTYPE_SIDEBAR,
            tab: appState.openDialog?.name === "help" ? "help" : "components",
          },
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
    if (!initialized.current) {
      initialized.current = true;
      setReady(true);
    }
    const version = getSceneVersion(elements);
    if (version !== sceneVersion.current) {
      sceneVersion.current = version;
      setSceneElements(elements.filter((element) => !element.isDeleted));
    }
    const next = signature(elements, appState, files);
    if (next === shown.current.signature) return;
    shown.current.signature = next;
    const serialized = serializeScene(elements, appState, files);
    if (serialized === shown.current.baseline) return;
    shown.current.disk = serialized;
    shown.current.baseline = serialized;
    save.schedule(serialized);
  };

  // Excalidraw uses Esc to drop a selection, a tool or a dialog; an Esc pressed with nothing of
  // that open has no other use, so it leaves the canvas.
  const onPrototypeShortcut = (event: KeyboardEvent<HTMLDivElement>) => {
    const typing = isTyping(event.target as HTMLElement);
    if (
      event.key === "Escape" &&
      onExit &&
      ready &&
      !presenting &&
      !typing &&
      !linkElement &&
      !imageExport
    ) {
      const state = api.current?.getAppState();
      if (
        state &&
        Object.keys(state.selectedElementIds).length === 0 &&
        state.activeTool.type === "selection" &&
        !state.editingTextElement &&
        !state.newElement &&
        !state.openDialog &&
        !state.openMenu &&
        !state.openPopup &&
        !state.openSidebar
      ) {
        event.preventDefault();
        event.stopPropagation();
        onExit();
        return;
      }
    }
    if (
      ready &&
      (event.metaKey || event.ctrlKey) &&
      event.shiftKey &&
      event.key.toLowerCase() === "e"
    ) {
      event.preventDefault();
      event.stopPropagation();
      setImageExport(true);
      return;
    }
    if (!ready || event.metaKey || event.ctrlKey || event.altKey || event.key !== "?") return;
    if (isTyping(event.target as HTMLElement)) return;
    event.preventDefault();
    event.stopPropagation();
    api.current?.toggleSidebar({
      name: PROTOTYPE_SIDEBAR,
      tab: "help",
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (presenting && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      stopPresentation();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key === "s") {
      event.preventDefault();
      save.saveNow();
      return;
    }
    // Plain keys are Excalidraw's tools; the workbench's own single-key
    // shortcuts must not fire from a drawing. Chords still reach the tab strip.
    if (!event.metaKey && !event.ctrlKey && !event.altKey) event.stopPropagation();
  };

  const navigateToPage = (pageId: string) => {
    const instance = api.current;
    const page = instance
      ?.getSceneElements()
      .find((element) => element.type === "frame" && element.id === pageId);
    if (!instance || !page) {
      setPresentationNotice(msg("目标页面已删除，这个跳转现在失效。"));
      return;
    }
    setCurrentPageId(page.id);
    setPresentationNotice(null);
    instance.scrollToContent(page, {
      fitToViewport: true,
      viewportZoomFactor: 0.88,
      animate: true,
      duration: 280,
    });
  };

  const followHotspot = (elementId: string) => {
    const elements = api.current?.getSceneElements() ?? [];
    const hit = elements.find((element) => element.id === elementId);
    const hotspot =
      hit?.type === "text" && hit.containerId
        ? (elements.find((element) => element.id === hit.containerId) ?? hit)
        : hit;
    const target = pageLinkTarget(hotspot?.link);
    if (target) navigateToPage(target);
  };

  const startPresentation = () => {
    const instance = api.current;
    if (!instance) return;
    const elements = instance.getSceneElements();
    const pages = prototypePages(elements);
    if (!pages.length) return;
    const selected = elements.find(
      (element) => instance.getAppState().selectedElementIds[element.id],
    );
    const selectedPage =
      selected?.type === "frame" ? selected.id : (selected?.frameId ?? pages[0]!.id);
    setPresenting(true);
    setCurrentPageId(selectedPage);
    setPresentationNotice(null);
    requestAnimationFrame(() => navigateToPage(selectedPage));
  };

  const stopPresentation = useCallback(() => {
    setPresenting(false);
    setPresentationNotice(null);
    const elements = api.current?.getSceneElements() ?? [];
    if (elements.length)
      requestAnimationFrame(() =>
        api.current?.scrollToContent(elements, {
          fitToContent: true,
          viewportZoomFactor: 0.82,
          animate: true,
          duration: 240,
        }),
      );
  }, []);

  useEffect(() => {
    if (!presenting) return;
    const exit = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      stopPresentation();
    };
    window.addEventListener("keydown", exit, true);
    return () => window.removeEventListener("keydown", exit, true);
  }, [presenting, stopPresentation]);

  useEffect(() => {
    if (!presenting || !currentPageId) return;
    const page = sceneElements.find(
      (element) => element.type === "frame" && element.id === currentPageId,
    );
    if (!page) return;
    const frame = requestAnimationFrame(() =>
      api.current?.scrollToContent(page, {
        fitToViewport: true,
        viewportZoomFactor: 0.88,
        animate: true,
        duration: 280,
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, [presenting, currentPageId, sceneElements]);

  if (initial.error)
    return (
      <p role="alert" className="px-5 py-4 text-[12.5px] text-red">
        {msg("这不是可以打开的 Excalidraw 场景文件：{0}", initial.error)}
      </p>
    );

  const name =
    title ||
    (path
      .split("/")
      .pop()
      ?.replace(/\.excalidraw\.json$/i, "") ??
      path);
  return (
    <div
      role="region"
      aria-label={msg("原型")}
      aria-busy={!ready}
      className="align-prototype relative h-full min-h-0 w-full"
      onKeyDownCapture={onPrototypeShortcut}
      onKeyDown={onKeyDown}
    >
      <div className="h-full" inert={!ready}>
        <Excalidraw
          excalidrawAPI={(instance) => (api.current = instance)}
          initialData={initialData}
          onChange={onChange}
          theme={resolved}
          langCode={lang === "en" ? "en" : "zh-CN"}
          name={name}
          UIOptions={UI_OPTIONS}
          aiEnabled={false}
          viewModeEnabled={presenting}
          zenModeEnabled={presenting}
          onPointerDown={(_tool, pointer) => {
            if (presenting && pointer.hit.element) followHotspot(pointer.hit.element.id);
          }}
          onLinkOpen={(element, event) => {
            if (!pageLinkTarget(element.link)) return;
            event.preventDefault();
            event.detail.nativeEvent.preventDefault();
            followHotspot(element.id);
          }}
          renderTopRightUI={(_mobile, appState) =>
            presenting ? null : (
              <div className="flex min-w-0 items-center gap-2">
                <SaveLine save={save} words={saveWord} />
                {api.current && (
                  <PrototypePageLinkButton
                    api={api.current}
                    selectedIds={appState.selectedElementIds}
                    onEdit={setLinkElement}
                  />
                )}
                <Button
                  size="md"
                  disabled={!ready || prototypePages(sceneElements).length === 0}
                  leftSection={<IconPlayerPlay size={16} />}
                  onClick={startPresentation}
                >
                  {msg("演示")}
                </Button>
                <Button
                  size="md"
                  disabled={!ready}
                  leftSection={<IconLayoutGridAdd size={16} />}
                  onClick={() =>
                    api.current?.toggleSidebar({ name: PROTOTYPE_SIDEBAR, tab: "components" })
                  }
                >
                  {msg("原型组件")}
                </Button>
              </div>
            )
          }
        >
          {!presenting && (
            <PrototypeControls
              api={api}
              ready={ready}
              name={name}
              onExportImage={() => setImageExport(true)}
            />
          )}
        </Excalidraw>
      </div>
      {presenting && (
        <PrototypePresentationBar
          pages={prototypePages(sceneElements)}
          currentPageId={currentPageId}
          elements={sceneElements}
          notice={presentationNotice}
          onPage={navigateToPage}
          onHotspot={followHotspot}
          onExit={stopPresentation}
        />
      )}
      {linkElement && api.current && (
        <PrototypePageLinkEditor
          key={linkElement}
          api={api.current}
          elementId={linkElement}
          onClose={() => setLinkElement(null)}
        />
      )}
      {imageExport && api.current && (
        <PrototypeImageExport api={api.current} name={name} onClose={() => setImageExport(false)} />
      )}
      {!ready && (
        <div
          role="status"
          className="absolute inset-0 z-10 grid min-w-0 place-items-center truncate bg-panel text-[12.5px] text-text-3"
        >
          {msg("读取中…")}
        </div>
      )}
    </div>
  );
}

/** Where the drawing stands with the file, in one short line at the top right of the canvas. */
function SaveLine({ save, words }: { save: FileSave; words: boolean }) {
  if (save.conflict)
    return (
      <div role="status" className="flex h-[--row] shrink-0 items-center gap-2 whitespace-nowrap">
        <span className="text-[11.5px] text-amber">{msg("文件有外部更新")}</span>
        <Button size="xs" onClick={() => void save.reload()}>
          {msg("载入文件当前内容")}
        </Button>
        <Button size="xs" onClick={save.keepLocal}>
          {msg("保存本地版本")}
        </Button>
      </div>
    );
  if (save.error)
    return (
      <div role="alert" className="flex h-[--row] shrink-0 items-center gap-2 whitespace-nowrap">
        <span title={save.error} className="text-[11.5px] text-red">
          {msg("保存失败，画布内容仍保留")}
        </span>
        <Button size="xs" onClick={() => save.saveNow()}>
          {msg("重试")}
        </Button>
      </div>
    );
  const progress =
    save.state === "saving"
      ? msg("保存中…")
      : save.state === "dirty"
        ? msg("未保存")
        : save.state === "saved"
          ? msg("已保存 · 刚刚")
          : "";
  // progress words belong to whoever owns them; an external version arriving is news either way
  const word = progress
    ? words
      ? progress
      : ""
    : save.externalUpdated
      ? msg("已载入外部更新")
      : "";
  if (!word) return null;
  return (
    <span
      role="status"
      aria-live="polite"
      className="flex h-[--row] shrink-0 items-center whitespace-nowrap text-[11.5px] text-text-3 tabular-nums"
    >
      {word}
    </span>
  );
}
