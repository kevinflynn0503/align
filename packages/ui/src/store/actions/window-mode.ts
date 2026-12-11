import type { Project } from "@align/contracts";

import type { ActionCtx } from "../types.js";

/**
 * What opening a repository does to the window's mode (flow-audit §2). From a window with no
 * project, a repository it has never listed starts the guide. From a window that already has
 * a project, it opens in the workbench instead — the project page then offers the setup and the
 * person decides — as long as a front desk exists to lead it; with none, the guide's first step
 * is choosing one. A repository the window already knew keeps the current mode: switching
 * projects never flips between guide and workbench, except from an empty window, which opens a
 * known project in the workbench.
 */
export function modeAfterOpen({ host, data, patch }: Pick<ActionCtx, "host" | "data" | "patch">) {
  const known = new Set(data.recents.map((recent) => recent.root));
  const hadProject = data.project !== null;
  const desk = host.frontDesk ? host.frontDesk().catch(() => null) : Promise.resolve(true);
  return (opened: Project, requested: string = opened.repoRoot) => {
    const isNew = !known.has(opened.repoRoot) && !known.has(requested);
    if (!isNew) {
      if (!hadProject) patch({ storedMode: "workbench" });
    } else if (!hadProject) patch({ storedMode: "guide" });
    else
      void desk.then((config) =>
        patch(
          config
            ? // the project page carries the offer; the previous project's channel does not exist here
              { storedMode: "workbench", nav: "project", view: "tree", panel: { kind: "none" } }
            : { storedMode: "guide" },
        ),
      );
  };
}
