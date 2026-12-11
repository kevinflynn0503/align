import { useQuery } from "@tanstack/react-query";

import type { RunFile } from "../data/model.js";
import { useHost } from "../host/context.js";
import { desktopBridge } from "../lib/desktop.js";

/**
 * A file on a Run's timeline: an image's preview, saving a copy, and showing
 * it in the file manager where the desktop shell offers that. The Host serves
 * only files its timeline names.
 */
export function useRunFile(runId: string, file: RunFile) {
  const host = useHost();
  const readable = Boolean(host.readRunFile);
  const preview = useQuery({
    queryKey: ["run-file", runId, file.path],
    // An echo of a just-sent file has no stored path yet; its bytes are in hand.
    enabled: readable && file.path !== "" && file.contentType.startsWith("image/"),
    queryFn: () => host.readRunFile!(runId, file.path),
    staleTime: Infinity,
  });
  const download = async () => {
    const url = preview.data ?? (await host.readRunFile!(runId, file.path));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
  };
  const bridge = desktopBridge();
  return {
    preview: preview.data,
    download: readable && file.path ? download : undefined,
    reveal:
      bridge?.revealRunFile && file.path ? () => void bridge.revealRunFile!(file.path) : undefined,
  };
}
