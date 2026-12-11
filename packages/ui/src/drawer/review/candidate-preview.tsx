import type { Review } from "@align/contracts";
import { Select } from "@mantine/core";
import { IconPlayerPlay } from "@tabler/icons-react";
import { useMemo, useState } from "react";

import { Button } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import { ExternalPagePreview } from "../../screens/files/component-preview/external.js";

export function CandidatePreview({ review }: { review: Review }) {
  const store = useStore();
  const resources = store.contextResources.filter((resource) =>
    resource.path.toLowerCase().endsWith(".html"),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const selected = resources.find((resource) => resource.id === selectedId) ?? resources[0];
  const source = useMemo(
    () => ({ kind: "review" as const, runId: review.runId, workId: review.taskId }),
    [review.runId, review.taskId],
  );

  if (!resources.length)
    return (
      <span className="min-w-0 truncate text-xs text-text-3">
        {msg("没有登记的 HTML 预览入口")}
      </span>
    );

  return (
    <>
      <div className="flex min-w-0 items-center gap-2">
        <Select
          size="xs"
          w={220}
          aria-label={msg("选择登记页面")}
          value={selected?.id ?? null}
          data={resources.map((resource) => ({ value: resource.id, label: resource.title }))}
          onChange={setSelectedId}
          allowDeselect={false}
        />
        <Button
          size="sm"
          variant="secondary"
          leftSection={<IconPlayerPlay size={14} />}
          disabled={!selected || !review.version}
          onClick={() => setOpen(true)}
        >
          {msg("预览受检页面")}
        </Button>
      </div>
      {open && selected && store.project && (
        <div className="absolute inset-0 z-20 bg-panel">
          <ExternalPagePreview
            resource={selected}
            repoRoot={store.project.repoRoot}
            source={source}
            onBack={() => setOpen(false)}
          />
        </div>
      )}
    </>
  );
}
