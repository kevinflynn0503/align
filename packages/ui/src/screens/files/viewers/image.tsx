import { IconPhoto } from "@tabler/icons-react";

import { msg } from "../../../lib/i18n.js";

export const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg"]);

/** The Host hands the renderer text only, so an image is announced rather than drawn. */
export function ImageViewer({ ext }: { ext: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line-2 px-6 py-12 text-center">
      <IconPhoto size={22} className="text-text-4" />
      <p className="text-[12.5px] text-text-2">
        {msg("图片预览需要二进制读取，Host 现在只给文本。")}
      </p>
      <p className="text-[12px] text-text-3">{msg(".{0} 文件可以在编辑器或访达里打开。", ext)}</p>
    </div>
  );
}
