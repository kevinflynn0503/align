import { Modal } from "@mantine/core";
import { IconHistory } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import type { ContentVersion } from "@align/contracts";

import { msg } from "../../lib/i18n.js";
import { documentVersionError, type DocumentRestoreReceipt } from "../../store.js";
import { Markdown } from "../markdown.js";
import { Button } from "../primitives.js";

export function DocumentHistory({
  current,
  versions,
  draftDirty,
  onOpen,
  prepareRestore,
  restore,
}: {
  current: ContentVersion | undefined;
  versions: readonly ContentVersion[];
  draftDirty: boolean;
  onOpen: () => void;
  prepareRestore: (version: ContentVersion) => void;
  restore: (revision: string, currentRevision: string) => Promise<DocumentRestoreReceipt>;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const historical = useMemo(
    () => versions.filter((version) => version.revision !== current?.revision),
    [versions, current?.revision],
  );
  const chosen = historical.find((version) => version.revision === selected) ?? historical[0];
  const close = () => {
    setOpen(false);
    setConfirming(false);
    setError(null);
  };

  return (
    <>
      <Button
        size="xs"
        variant="ghost"
        leftSection={<IconHistory size={14} />}
        onClick={() => {
          onOpen();
          setOpen(true);
          setSelected(historical[0]?.revision ?? null);
        }}
      >
        {msg("历史")}
      </Button>
      <Modal opened={open} onClose={close} centered size="xl" title={msg("版本历史")}>
        {!chosen || !current ? (
          <p className="text-[12.5px] text-text-3">{msg("还没有可恢复的批注版本。")}</p>
        ) : (
          <>
            <div className="mb-3 flex min-w-0 flex-wrap gap-2">
              {historical.map((version) => (
                <Button
                  key={version.revision}
                  size="xs"
                  variant={version.revision === chosen.revision ? "purple" : "ghost"}
                  onClick={() => {
                    setSelected(version.revision);
                    setConfirming(false);
                    setError(null);
                  }}
                >
                  {msg("版本 {0}", version.revision.slice(0, 8))}
                </Button>
              ))}
            </div>
            {draftDirty && (
              <p
                role="status"
                className="mb-3 rounded-md bg-tint-amber p-2 text-[12px] text-text-2"
              >
                {msg("编辑器中的当前草稿会保留；恢复后可继续核对或保存草稿。")}
              </p>
            )}
            <div className="grid min-w-0 gap-3 md:grid-cols-2">
              <VersionPane title={msg("当前内容")} version={current} />
              <VersionPane title={msg("待恢复版本")} version={chosen} />
            </div>
            {error && (
              <p role="alert" className="mt-3 text-[12px] text-red">
                {msg("恢复失败，当前草稿仍保留：{0}", error)}
              </p>
            )}
            {confirming ? (
              <div className="mt-4 rounded-md bg-block p-3">
                <p className="text-[12.5px] text-text-2">
                  {msg("恢复会把该版本写成新的当前修改，已有版本不会改变。")}
                </p>
                <div className="mt-3 flex justify-end gap-2">
                  <Button size="xs" variant="ghost" onClick={() => setConfirming(false)}>
                    {msg("取消")}
                  </Button>
                  <Button
                    size="xs"
                    variant="primary"
                    loading={busy}
                    onClick={() => {
                      prepareRestore(chosen);
                      setBusy(true);
                      setError(null);
                      void restore(chosen.revision, current.revision)
                        .then(close)
                        .catch((reason) => {
                          setError(documentVersionError(reason));
                          setConfirming(false);
                        })
                        .finally(() => setBusy(false));
                    }}
                  >
                    {msg("确认恢复")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex justify-end">
                <Button size="xs" variant="primary" onClick={() => setConfirming(true)}>
                  {msg("恢复此版本")}
                </Button>
              </div>
            )}
          </>
        )}
      </Modal>
    </>
  );
}

function VersionPane({ title, version }: { title: string; version: ContentVersion }) {
  return (
    <section className="min-w-0 rounded-lg border border-line-1 p-3">
      <div className="mb-2 flex min-w-0 items-center gap-2">
        <h3 className="truncate min-w-0 text-[12px] font-medium">{title}</h3>
        <span className="ml-auto shrink-0 whitespace-nowrap font-mono text-[10.5px] text-text-3">
          {version.revision.slice(0, 8)}
        </span>
      </div>
      <div className="max-h-[46vh] overflow-auto text-[12.5px]">
        <Markdown content={version.body} />
      </div>
    </section>
  );
}
