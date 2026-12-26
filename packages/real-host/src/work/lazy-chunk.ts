import type { Language } from "@align/contracts";

const UPDATED = {
  zh: "应用已更新，这部分功能的旧文件已被替换。后台服务会在运行中的任务结束后切换到新版本，之后再试。",
  en: "Align was updated and this feature's old files were replaced. The background service switches to the new version after the running tasks finish; try again then.",
};

/**
 * A Host that outlives an app update still points at the old bundle's content-hashed chunks,
 * which the update removed; Node reports that as ERR_MODULE_NOT_FOUND on the lazy import.
 */
export async function importChunk<T>(load: () => Promise<T>, language?: Language): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "ERR_MODULE_NOT_FOUND") throw error;
    const message = language ? UPDATED[language] : `${UPDATED.zh} / ${UPDATED.en}`;
    throw new Error(message, { cause: error });
  }
}
