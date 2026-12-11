import { IconDownload, IconFile, IconFolderOpen, IconPhoto } from "@tabler/icons-react";

import type { RunFile } from "../data/model.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";
import { useRunFile } from "../store.js";

import { IconButton } from "./primitives.js";

function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * A file in a conversation: one the person attached (right, like their
 * message) or one the agent handed over (left). Images show a preview; every
 * file can be saved, and shown in the file manager on the desktop.
 */
export function RunFileCard({
  runId,
  file,
  className,
  previewSrc,
}: {
  runId: string;
  file: RunFile;
  className?: string;
  /** The image's bytes when they are already in hand (a file just sent, before the Host stores it). */
  previewSrc?: string | undefined;
}) {
  const stored = useRunFile(runId, file);
  const { download, reveal } = stored;
  const preview = previewSrc ?? stored.preview;
  const image = file.contentType.startsWith("image/");
  return (
    <div className={cn("flex min-w-0", file.role === "human" && "justify-end", className)}>
      <div
        role="group"
        aria-label={file.name}
        className="flex min-w-0 max-w-[82%] flex-col overflow-hidden rounded-xl border border-line-1 bg-panel"
      >
        {image && preview && (
          <img src={preview} alt={file.name} className="max-h-60 min-w-0 object-contain" />
        )}
        <div className="flex h-[var(--row)] min-w-0 items-center gap-2 pl-3 pr-1">
          {image ? (
            <IconPhoto size={14} className="shrink-0 text-text-3" />
          ) : (
            <IconFile size={14} className="shrink-0 text-text-3" />
          )}
          <span className="min-w-0 flex-1 truncate text-[12px] text-text-1" title={file.name}>
            {file.name}
          </span>
          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-text-3">
            {sizeText(file.size)}
          </span>
          {download && (
            <IconButton label={msg("保存副本")} size="xs" onClick={() => void download()}>
              <IconDownload size={14} />
            </IconButton>
          )}
          {reveal && (
            <IconButton label={msg("在文件夹中显示")} size="xs" onClick={reveal}>
              <IconFolderOpen size={14} />
            </IconButton>
          )}
        </div>
      </div>
    </div>
  );
}
