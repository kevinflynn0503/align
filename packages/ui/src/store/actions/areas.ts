import type { ActionCtx, Actions } from "../types.js";

type AreaActions = Pick<Actions, "saveNode" | "deleteNode">;

/** A node id has to survive in a path, so it is the title reduced to url-safe characters. */
const idFor = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-|-$/g, "") || `node-${Date.now()}`;

/** The work tree: create, edit and delete the nodes tasks hang off. */
export function areaActions({
  host,
  helpers,
  run,
  client,
  data,
  ui,
  afterDelete,
}: ActionCtx): AreaActions {
  return {
    saveNode: async (input) => {
      const existing = input.id ? helpers.nodeById(input.id) : undefined;
      // two nodes may share a title, so a new id carries a random tail
      const id = input.id ?? `${idFor(input.title)}-${crypto.randomUUID()}`;
      let saved = false;
      await run(async () => {
        await host.saveArea(
          {
            id,
            title: input.title,
            parentId: input.parent,
            owner: input.owner,
            ...(input.replaceOwner ? { replaceOwner: true } : {}),
            summary: input.summary,
            paths: input.paths ?? existing?.paths ?? [],
            docs: input.docs ?? existing?.docs ?? [],
            ...((input.workType ?? existing?.workType)
              ? { workType: input.workType ?? existing!.workType! }
              : {}),
            ...((input.workState ?? existing?.workState)
              ? { workState: input.workState ?? existing!.workState! }
              : {}),
            ...(input.ownerLabel !== undefined
              ? { ownerLabel: input.ownerLabel }
              : existing?.ownerLabel !== undefined
                ? { ownerLabel: existing.ownerLabel }
                : {}),
            ...(input.acceptance !== undefined
              ? { acceptance: input.acceptance }
              : existing?.acceptance !== undefined
                ? { acceptance: existing.acceptance }
                : {}),
            ...(input.policy !== undefined
              ? { policy: input.policy }
              : existing?.policy !== undefined
                ? { policy: existing.policy }
                : {}),
          },
          data.project?.repoRoot,
        );
        await client.invalidateQueries();
        saved = true;
      });
      return saved ? id : null;
    },
    deleteNode: async (id) => {
      let deleted = false;
      // Taken before the Host answers: afterwards the nodes are gone.
      const gone = new Set([id]);
      for (let grew = true; grew;) {
        grew = false;
        for (const n of data.nodes)
          if (n.parent && gone.has(n.parent) && !gone.has(n.id)) {
            gone.add(n.id);
            grew = true;
          }
      }
      await run(async () => {
        await host.deleteArea(id, { withContents: true });
        await client.invalidateQueries();
        deleted = true;
        const here = ui.nav.startsWith("channel:") ? ui.nav.slice(8) : null;
        afterDelete(
          here && gone.has(here) ? { nav: "project", panel: { kind: "none" } } : undefined,
        );
      });
      return deleted;
    },
  };
}
