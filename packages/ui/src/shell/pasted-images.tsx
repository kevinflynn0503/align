import { Tooltip } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { type ClipboardEvent, useCallback, useEffect, useRef, useState } from "react";

import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";
import { useProjectImages } from "../store.js";

/*
 * Images pasted into any input: each is saved as a project image at once and
 * shown as a small thumbnail with a remove button until the text is sent.
 * Previews are object URLs, revoked when removed, cleared or unmounted.
 */

export interface PastedImage {
  /** The project path the Host saved it under, e.g. `.work/assets/…png`. */
  path: string;
  preview: string;
}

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

export function usePastedImages() {
  const { uploadImage } = useProjectImages();
  const [images, setImages] = useState<PastedImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const latest = useRef(images);
  latest.current = images;
  useEffect(() => () => latest.current.forEach((image) => URL.revokeObjectURL(image.preview)), []);

  /** Takes the images off a paste; true when there were any (the paste is then consumed). */
  const onPaste = (event: ClipboardEvent<HTMLElement>): boolean => {
    const files = clipboardImages(event.clipboardData);
    if (files.length === 0) return false;
    event.preventDefault();
    setError(null);
    setUploading((n) => n + 1);
    void Promise.all(
      files.map(async (file) => ({
        path: await uploadImage(file),
        preview: URL.createObjectURL(file),
      })),
    )
      .then((next) => setImages((current) => [...current, ...next]))
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : msg("图片读取失败")),
      )
      .finally(() => setUploading((n) => n - 1));
    return true;
  };

  const remove = (index: number) =>
    setImages((current) => {
      const gone = current[index];
      if (gone) URL.revokeObjectURL(gone.preview);
      return current.filter((_, i) => i !== index);
    });

  const clear = useCallback(() => {
    latest.current.forEach((image) => URL.revokeObjectURL(image.preview));
    setImages([]);
    setError(null);
  }, []);

  return { images, error, uploading: uploading > 0, onPaste, remove, clear };
}

export type PastedImages = ReturnType<typeof usePastedImages>;

/** `@path` references for a chat message, one per pasted image. */
export function imageRefs(images: readonly PastedImage[]): string {
  return images.map((image) => `@${image.path}`).join(" ");
}

/** Markdown image lines for a stored body. */
export function imageMarkdown(images: readonly PastedImage[]): string {
  return images.map((image) => `![](${image.path})`).join("\n");
}

/** The pasted images as thumbnails, each with its own remove button. */
export function PastedImageStrip({
  pasted,
  size = "md",
  className,
}: {
  pasted: PastedImages;
  /** `sm` fits inside a single row; `md` sits above a text area. */
  size?: "sm" | "md";
  className?: string;
}) {
  if (pasted.images.length === 0 && !pasted.error) return null;
  return (
    <div className={cn("flex min-w-0 shrink-0 items-center gap-1.5 overflow-x-auto", className)}>
      {pasted.images.map((image, index) => (
        <div key={`${image.path}-${index}`} className="relative shrink-0">
          <img
            src={image.preview}
            alt={image.path}
            className={cn(
              "shrink-0 rounded-md border border-line-1 object-cover",
              size === "sm" ? "size-6" : "size-14",
            )}
          />
          <Tooltip label={msg("移除图片")}>
            <button
              type="button"
              aria-label={msg("移除图片")}
              onClick={() => pasted.remove(index)}
              className={cn(
                "absolute grid cursor-pointer place-items-center rounded-full border border-line-1 bg-panel text-text-2 hover:bg-hover hover:text-text-1",
                size === "sm" ? "right-0 top-0 size-3.5" : "right-0.5 top-0.5 size-4",
              )}
            >
              <IconX size={size === "sm" ? 8 : 10} />
            </button>
          </Tooltip>
        </div>
      ))}
      {pasted.error && (
        <p role="alert" className="min-w-0 truncate text-[11px] text-red">
          {pasted.error}
        </p>
      )}
    </div>
  );
}
