import { exportToBlob, exportToSvg } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Checkbox, Modal } from "@mantine/core";
import { IconDownload } from "@tabler/icons-react";
import { useEffect, useState } from "react";

import { Button, Segment } from "../../../components/primitives.js";
import { msg } from "../../../lib/i18n.js";

import { downloadBlob } from "./import.js";

/** Export the current snapshot, without asking an embedded browser for a native file picker. */
export function PrototypeImageExport({
  api,
  name,
  onClose,
}: {
  api: ExcalidrawImperativeAPI;
  name: string;
  onClose: () => void;
}) {
  const [snapshot] = useState(() => ({
    elements: api.getSceneElements(),
    appState: api.getAppState(),
    files: api.getFiles(),
  }));
  const [selected] = useState(() => {
    const ids = new Set(
      Object.keys(snapshot.appState.selectedElementIds).filter(
        (id) => snapshot.appState.selectedElementIds[id],
      ),
    );
    // A selected frame/container includes its contents and bound text.
    let previous = -1;
    while (previous !== ids.size) {
      previous = ids.size;
      for (const element of snapshot.elements) {
        if (
          (element.frameId && ids.has(element.frameId)) ||
          (element.type === "text" && element.containerId && ids.has(element.containerId))
        )
          ids.add(element.id);
      }
    }
    return snapshot.elements.filter((element) => ids.has(element.id));
  });
  const [onlySelected, setOnlySelected] = useState(selected.length > 0);
  const [format, setFormat] = useState<"png" | "svg">("png");
  const [background, setBackground] = useState(true);
  const [dark, setDark] = useState(false);
  const [embed, setEmbed] = useState(false);
  const [scale, setScale] = useState("2");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ blob: Blob; url: string; format: "png" | "svg" } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let url: string | undefined;
    setResult(null);
    setError(null);
    const prepare = async () => {
      const elements = onlySelected ? selected : snapshot.elements;
      if (!elements.length) throw new Error(msg("请先添加一些图形。"));
      const options = {
        elements,
        files: snapshot.files,
        appState: {
          ...snapshot.appState,
          exportBackground: background,
          exportWithDarkMode: dark,
          exportEmbedScene: embed,
        },
        exportPadding: 16,
      };
      const blob =
        format === "png"
          ? await exportToBlob({
              ...options,
              mimeType: "image/png",
              getDimensions: (width: number, height: number) => ({
                width: width * Number(scale),
                height: height * Number(scale),
                scale: Number(scale),
              }),
            })
          : new Blob([(await exportToSvg(options)).outerHTML], { type: "image/svg+xml" });
      if (cancelled) return;
      url = URL.createObjectURL(blob);
      setResult({ blob, url, format });
    };
    void prepare().catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [snapshot, selected, onlySelected, format, background, dark, embed, scale, retry]);

  return (
    <Modal
      opened
      onClose={onClose}
      title={msg("导出图片")}
      centered
      size={680}
      radius="lg"
      closeButtonProps={{ "aria-label": msg("关闭") }}
    >
      <div className="@container min-w-0">
        <div className="grid min-w-0 grid-cols-1 gap-5 @min-[480px]:grid-cols-[1fr_220px]">
          <div className="flex min-h-[220px] min-w-0 items-center justify-center overflow-hidden rounded-xl border border-line-1 bg-block p-4">
            {result ? (
              <img
                src={result.url}
                alt={msg("原型导出预览")}
                className="max-h-[360px] max-w-full object-contain"
              />
            ) : (
              <p
                role={error ? "alert" : "status"}
                className="text-[12px] leading-relaxed text-text-3"
              >
                {error ?? msg("正在生成图片…")}
              </p>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Segment
              value={format}
              onChange={setFormat}
              items={[
                { value: "png", label: "PNG" },
                { value: "svg", label: "SVG" },
              ]}
            />
            {selected.length > 0 && (
              <Checkbox
                label={msg("仅导出选中内容")}
                checked={onlySelected}
                onChange={(event) => setOnlySelected(event.currentTarget.checked)}
              />
            )}
            <Checkbox
              label={msg("包含背景")}
              checked={background}
              onChange={(event) => setBackground(event.currentTarget.checked)}
            />
            <Checkbox
              label={msg("深色图片")}
              checked={dark}
              onChange={(event) => setDark(event.currentTarget.checked)}
            />
            <Checkbox
              label={msg("包含可编辑场景")}
              checked={embed}
              onChange={(event) => setEmbed(event.currentTarget.checked)}
            />
            {format === "png" && (
              <div className="flex min-w-0 flex-col gap-2">
                <span className="min-w-0 truncate text-[12px] text-text-3">{msg("清晰度")}</span>
                <Segment
                  value={scale}
                  onChange={setScale}
                  items={["1", "2", "3"].map((value) => ({ value, label: `${value}×` }))}
                />
              </div>
            )}
            {error && (
              <Button variant="ghost" onClick={() => setRetry((value) => value + 1)}>
                {msg("重试")}
              </Button>
            )}
          </div>
        </div>
        <div className="mt-5 flex min-w-0 items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {msg("取消")}
          </Button>
          <Button
            variant="primary"
            disabled={!result || result.format !== format}
            leftSection={<IconDownload size={14} />}
            onClick={() =>
              result &&
              result.format === format &&
              downloadBlob(result.blob, `${name}.${result.format}`)
            }
          >
            {msg("下载图片")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
