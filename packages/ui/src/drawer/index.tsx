import { RunDetail } from "./run-detail.js";
import { WorkDetail } from "../components/work-detail/index.js";
import { msg } from "../lib/i18n.js";
import { Drawer } from "../shell/Drawer.js";
import { useStore } from "../store.js";

/*
 * What the detail shows, decided by `store.panel`: a task or a node, in the
 * one detail both share (interaction §4). The shell has one mounting point for
 * whatever is open over the screen.
 */

export type { Pane } from "../components/work-detail/index.js";

export function DetailModals({ inline = false }: { inline?: boolean }) {
  const s = useStore();
  if (s.panel.kind === "none") return null;
  const panel = s.panel;
  const run =
    panel.kind === "task" && (panel.pane ? panel.pane !== "detail" : panel.tab === "chat");
  return (
    <Drawer
      inline={inline}
      label={run ? msg("运行详情") : panel.kind === "task" ? msg("任务详情") : msg("节点详情")}
    >
      {panel.kind === "task" ? (
        run ? (
          <RunDetail
            id={panel.id}
            pane={panel.pane === "diff" ? "diff" : "chat"}
            {...(panel.runId ? { runId: panel.runId } : {})}
          />
        ) : (
          <WorkDetail kind="task" id={panel.id} />
        )
      ) : (
        <WorkDetail kind="node" id={panel.id} />
      )}
    </Drawer>
  );
}
