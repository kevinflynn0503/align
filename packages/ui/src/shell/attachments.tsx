import { Tooltip } from "@mantine/core";
import type { TurnAttachment } from "@align/contracts";
import { IconFile, IconX } from "@tabler/icons-react";
import { type ClipboardEvent, useCallback, useRef, useState } from "react";

import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";

/*
 * What a person attaches to a chat message: files picked with the paperclip
 * and images pasted from the clipboard are the same thing, a name and the
 * bytes. They travel with the message as `TurnAttachment`s; the Host stores
 * them with the Run and the agent fetches them through the runtime's own
 * attachment commands. Nothing is written into the repository.
 */

/** What one attached file may weigh; larger files are refused before they are read. */
const MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface AttachedFile {
  name: string;
  dataUrl: string;
}

const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error(msg("文件读取失败")));
    reader.readAsDataURL(file);
  });

/** The image files on a clipboard, whether it carries them as items or as files. */
function clipboardImages(data: DataTransfer): File[] {
  const fromItems = [...data.items]
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
  return fromItems.length
    ? fromItems
    : [...data.files].filter((file) => file.type.startsWith("image/"));
}

const isImage = (file: AttachedFile) => file.dataUrl.startsWith("data:image/");

export function useAttachments() {
  const [files, setFiles] = useState<AttachedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(0);
  const pastes = useRef(0);

  const add = useCallback(async (list: readonly File[]) => {
    setError(null);
    setReading((n) => n + 1);
    try {
      const big = list.find((file) => file.size > MAX_FILE_BYTES);
      if (big) throw new Error(msg("{0} 超过 25 MB，无法附加", big.name));
      const read = await Promise.all(
        list.map(async (file) => ({
          name: file.name || `image-${++pastes.current}.png`,
          dataUrl: await readDataUrl(file),
        })),
      );
      setFiles((current) => [...current, ...read]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : msg("文件读取失败"));
    } finally {
      setReading((n) => n - 1);
    }
  }, []);

  /** Takes the images off a paste; true when there were any (the paste is then consumed). */
  const onPaste = (event: ClipboardEvent<HTMLElement>): boolean => {
    const images = clipboardImages(event.clipboardData);
    if (images.length === 0) return false;
    event.preventDefault();
    void add(images);
    return true;
  };
  const remove = (index: number) => setFiles((current) => current.filter((_, i) => i !== index));
  const clear = useCallback(() => {
    setFiles([]);
    setError(null);
  }, []);
  const attachments: TurnAttachment[] = files.map(({ name, dataUrl }) => ({ name, dataUrl }));

  return {
    files,
    attachments,
    error,
    reading: reading > 0,
    add,
    onPaste,
    remove,
    clear,
  };
}

export type Attachments = ReturnType<typeof useAttachments>;

/** The attached files: images as thumbnails, other files as chips, each with its own remove button. */
export function AttachmentStrip({
  attached,
  className,
}: {
  attached: Attachments;
  className?: string;
}) {
  if (attached.files.length === 0 && !attached.error) return null;
  return (
    <div className={cn("flex min-w-0 shrink-0 flex-wrap items-center gap-1.5", className)}>
      {attached.files.map((file, index) =>
        isImage(file) ? (
          <div key={`${file.name}-${index}`} className="relative shrink-0">
            <img
              src={file.dataUrl}
              alt={file.name}
              className="size-14 shrink-0 rounded-md border border-line-1 object-cover"
            />
            <Tooltip label={msg("移除图片")}>
              <button
                type="button"
                aria-label={msg("移除图片 {0}", file.name)}
                onClick={() => attached.remove(index)}
                className="absolute right-0.5 top-0.5 grid size-4 cursor-pointer place-items-center rounded-full border border-line-1 bg-panel text-text-2 hover:bg-hover hover:text-text-1"
              >
                <IconX size={10} />
              </button>
            </Tooltip>
          </div>
        ) : (
          <span
            key={`${file.name}-${index}`}
            className="flex h-6 min-w-0 max-w-full shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-line-1 pl-1.5 pr-0.5 text-[12px] text-text-2"
          >
            <IconFile size={12} className="shrink-0 text-text-3" />
            <span className="min-w-0 max-w-48 truncate">{file.name}</span>
            <Tooltip label={msg("移除文件")}>
              <button
                type="button"
                aria-label={msg("移除文件 {0}", file.name)}
                onClick={() => attached.remove(index)}
                className="grid size-4 shrink-0 cursor-pointer place-items-center rounded text-text-3 hover:bg-hover hover:text-text-1"
              >
                <IconX size={10} />
              </button>
            </Tooltip>
          </span>
        ),
      )}
      {attached.error && (
        <p role="alert" className="min-w-0 truncate text-[11px] text-red">
          {attached.error}
        </p>
      )}
    </div>
  );
}
