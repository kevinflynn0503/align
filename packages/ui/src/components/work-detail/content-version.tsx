import { Modal } from "@mantine/core";
import { useState } from "react";
import { msg } from "../../lib/i18n.js";
import { contentError, type ContentPreview, type ContentVersion } from "../../store.js";
import { Markdown } from "../markdown.js";
import { Button } from "../primitives.js";

function VersionBody({ version }: { version: ContentVersion }) {
  if (version.format === "image")
    return (
      <img
        src={version.body}
        alt={version.title}
        className="mx-auto max-h-[55vh] max-w-full object-contain"
      />
    );
  if (version.format === "text")
    return <pre className="whitespace-pre-wrap break-words font-mono text-xs">{version.body}</pre>;
  return <Markdown content={version.body} />;
}

export function ContentVersionDialog({
  preview,
  initiallyAdopted,
  adopt,
  close,
}: {
  preview: ContentPreview;
  initiallyAdopted: boolean;
  adopt: () => Promise<boolean>;
  close: () => void;
}) {
  const [previous, setPrevious] = useState(
    !preview.version || (initiallyAdopted && Boolean(preview.adopted)),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const version = previous ? preview.adopted! : preview.version!;
  const already = preview.adopted?.revision === preview.version?.revision;
  return (
    <Modal opened onClose={close} title={version.title || msg("资料版本")} size={760} centered>
      <div className="mb-4 flex min-w-0 items-center gap-2">
        {preview.version && (
          <Button
            size="sm"
            variant={previous ? "ghost" : "purple"}
            aria-pressed={!previous}
            onClick={() => setPrevious(false)}
          >
            {msg("当前内容")}
          </Button>
        )}
        {preview.adopted && (
          <Button
            size="sm"
            variant={previous ? "purple" : "ghost"}
            aria-pressed={previous}
            onClick={() => setPrevious(true)}
          >
            {msg("已采用版本")}
          </Button>
        )}
        <span className="min-w-0 flex-1 truncate text-right text-xs text-text-3">
          {previous || already ? msg("已固定版本") : msg("待采用")}
        </span>
      </div>
      <div className="max-h-[55vh] overflow-y-auto rounded-xl border border-line-1 p-5">
        <VersionBody version={version} />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-text-3">
        {msg("采用后会保留这一版内容，源文档后续修改不会覆盖它。")}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={close}>
          {msg("关闭")}
        </Button>
        {!previous && (
          <Button
            variant="primary"
            loading={busy}
            disabled={already}
            onClick={() => {
              setBusy(true);
              setError(null);
              void adopt()
                .then((ok) => {
                  if (ok) close();
                })
                .catch((e) => setError(contentError(e)))
                .finally(() => setBusy(false));
            }}
          >
            {already ? msg("已采用") : msg("采用这一版本")}
          </Button>
        )}
      </div>
    </Modal>
  );
}
