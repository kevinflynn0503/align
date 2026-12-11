import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Modal, Select } from "@mantine/core";
import { IconPlayerPlay, IconUnlink } from "@tabler/icons-react";
import { useMemo, useState } from "react";

import { Button } from "../../../components/primitives.js";
import { msg } from "../../../lib/i18n.js";

import {
  pageLinkTarget,
  prototypeHotspots,
  type PrototypePage,
  selectedPrototypeShape,
  withPageTarget,
} from "./page-links.js";

export function PrototypePageLinkButton({
  api,
  selectedIds,
  onEdit,
}: {
  api: ExcalidrawImperativeAPI;
  selectedIds: Readonly<Record<string, boolean>>;
  onEdit: (elementId: string) => void;
}) {
  const selected = selectedPrototypeShape(api.getSceneElements(), selectedIds);
  return (
    <Button
      size="md"
      disabled={!selected}
      title={selected ? undefined : msg("请先选中一个形状")}
      onClick={() => selected && onEdit(selected.id)}
    >
      {msg("页面跳转")}
    </Button>
  );
}

export function PrototypePageLinkEditor({
  api,
  elementId,
  onClose,
}: {
  api: ExcalidrawImperativeAPI;
  elementId: string;
  onClose: () => void;
}) {
  const elements = api.getSceneElements();
  const element = elements.find((candidate) => candidate.id === elementId);
  const pages = useMemo(
    () =>
      elements
        .filter((candidate) => candidate.type === "frame")
        .map((candidate, index) => ({
          value: candidate.id,
          label: candidate.name?.trim() || msg("页面 {0}", index + 1),
        })),
    [elements],
  );
  const existing = pageLinkTarget(element?.link);
  const [target, setTarget] = useState(
    existing && pages.some((page) => page.value === existing) ? existing : null,
  );
  const invalid = Boolean(existing && !pages.some((page) => page.value === existing));

  const apply = (nextTarget: string | null) => {
    const state = api.getAppState();
    const next = withPageTarget(
      api.getSceneElementsIncludingDeleted(),
      { [elementId]: true },
      nextTarget,
    );
    if (!next) return;
    api.updateScene({
      elements: next,
      appState: { selectedElementIds: state.selectedElementIds },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    onClose();
  };

  return (
    <Modal
      opened
      centered
      size={460}
      radius="lg"
      title={msg("设置点击目标")}
      onClose={onClose}
      closeButtonProps={{ "aria-label": msg("关闭") }}
    >
      <div className="space-y-4">
        <p className="text-[12.5px] leading-relaxed text-text-2">
          {msg("演示时点击这个形状，将打开所选页面。")}
        </p>
        <Select
          label={msg("目标页面")}
          placeholder={pages.length ? msg("选择页面") : msg("请先插入另一个页面")}
          data={pages}
          value={target}
          onChange={setTarget}
          searchable={pages.length > 6}
          nothingFoundMessage={msg("没有可用页面")}
        />
        {invalid && (
          <p role="alert" className="text-[12px] text-red">
            {msg("原目标页面已删除，这个跳转现在失效。")}
          </p>
        )}
        <div className="flex justify-between gap-3">
          <Button
            variant="ghost"
            leftSection={<IconUnlink size={15} />}
            disabled={!existing}
            onClick={() => apply(null)}
          >
            {msg("清除跳转")}
          </Button>
          <div className="flex gap-2">
            <Button onClick={onClose}>{msg("取消")}</Button>
            <Button variant="primary" disabled={!target} onClick={() => apply(target)}>
              {msg("保存")}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function PrototypePresentationBar({
  pages,
  currentPageId,
  elements,
  notice,
  onPage,
  onHotspot,
  onExit,
}: {
  pages: readonly PrototypePage[];
  currentPageId: string;
  elements: readonly ExcalidrawElement[];
  notice: string | null;
  onPage: (pageId: string) => void;
  onHotspot: (elementId: string) => void;
  onExit: () => void;
}) {
  const hotspots = prototypeHotspots(elements, currentPageId);
  return (
    <div className="prototype-presentation-bar" role="toolbar" aria-label={msg("原型演示")}>
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
        <span className="shrink-0 whitespace-nowrap px-1 text-[11px] text-text-3">
          {msg("页面")}
        </span>
        {pages.map((page) => (
          <Button
            key={page.id}
            size="xs"
            variant={page.id === currentPageId ? "purple" : "ghost"}
            aria-pressed={page.id === currentPageId}
            onClick={() => onPage(page.id)}
          >
            {/^\d+$/.test(page.title) ? msg("页面 {0}", page.title) : page.title}
          </Button>
        ))}
        {hotspots.length > 0 && (
          <span className="ml-2 shrink-0 whitespace-nowrap px-1 text-[11px] text-text-3">
            {msg("热点")}
          </span>
        )}
        {hotspots.map((hotspot) => (
          <Button
            key={hotspot.id}
            size="xs"
            variant="ghost"
            disabled={!hotspot.valid}
            title={hotspot.valid ? msg("打开目标页面") : msg("目标页面已删除")}
            onClick={() => onHotspot(hotspot.id)}
          >
            {hotspot.label || msg("热点")}
          </Button>
        ))}
      </div>
      {notice && (
        <p role="status" className="min-w-0 flex-1 truncate text-[11px] text-text-2">
          {notice}
        </p>
      )}
      <Button
        variant="primary"
        size="sm"
        leftSection={<IconPlayerPlay size={14} />}
        onClick={onExit}
      >
        {msg("返回编辑 · Esc")}
      </Button>
    </div>
  );
}
