import { Modal } from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useMemo, useState } from "react";

import { msg } from "../../lib/i18n.js";
import { useRepoFilePaths } from "../../store.js";

const SHOWN = 80;

/**
 * Registering is picking a file the repository already has: the list is the repository's own
 * files (never anything already in the directory), narrowed by what is typed.
 */
export function RegisterFileModal({
  opened,
  registered,
  onClose,
  onPick,
}: {
  opened: boolean;
  registered: ReadonlySet<string>;
  onClose: () => void;
  onPick: (path: string) => void;
}) {
  const [query, setQuery] = useState("");
  const files = useRepoFilePaths(opened);
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (files.data ?? [])
      .filter((path) => !registered.has(path) && (!needle || path.toLowerCase().includes(needle)))
      .slice(0, SHOWN);
  }, [files.data, registered, query]);
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={msg("登记文件")}
      centered
      size="md"
      closeButtonProps={{ "aria-label": msg("关闭") }}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <p className="text-[12.5px] text-text-3">
          {msg("选一个仓库里已有的文件，登记后它会出现在上下文目录里。")}
        </p>
        <label className="flex h-(--row) items-center gap-2 rounded-md border border-line-1 bg-panel px-3 text-[12.5px]">
          <IconSearch size={14} aria-hidden className="shrink-0 text-text-3" />
          <input
            data-autofocus
            aria-label={msg("搜索仓库文件")}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={msg("搜索仓库文件")}
            className="h-full min-w-0 flex-1 bg-transparent text-text-1 outline-none placeholder:text-text-3"
          />
        </label>
        <div role="list" className="max-h-72 min-h-24 overflow-y-auto">
          {files.isPending && (
            <p role="status" className="px-2 text-[12.5px] text-text-3">
              {msg("加载中…")}
            </p>
          )}
          {!files.isPending && matches.length === 0 && (
            <p className="px-2 text-[12.5px] text-text-3">{msg("没有可登记的文件")}</p>
          )}
          {matches.map((path) => (
            <button
              key={path}
              type="button"
              role="listitem"
              onClick={() => onPick(path)}
              className="flex h-(--row) w-full min-w-0 cursor-pointer items-center rounded-md px-2 text-left text-[12.5px] text-text-1 hover:bg-hover"
            >
              <span className="min-w-0 truncate">{path}</span>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
