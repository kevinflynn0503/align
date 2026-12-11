import {
  type Area,
  type ProjectChannel,
  type Task,
  type WorkTypeDefinition,
  workIsClosed,
} from "@align/contracts";

/**
 * A project's channels, the way the sidebar lists them: the children of its project-role roots,
 * or, in a project without one, its top-level areas.
 */
export function topChannels(
  areas: readonly Area[],
  types: readonly WorkTypeDefinition[],
): readonly Area[] {
  const role = (area: Area) => types.find((type) => type.id === area.workType)?.role;
  const roots = new Set(
    areas.filter((a) => a.parentId === null && role(a) === "project").map((a) => a.id),
  );
  if (roots.size === 0) return areas.filter((a) => a.parentId === null);
  return areas.filter((a) => a.parentId !== null && roots.has(a.parentId) && role(a) !== "project");
}

/** Each channel with the number of unfinished tasks anywhere under it. */
export function channelOutline(
  areas: readonly Area[],
  tasks: readonly Task[],
  types: readonly WorkTypeDefinition[],
): readonly ProjectChannel[] {
  const children = new Map<string, string[]>();
  for (const area of areas)
    if (area.parentId)
      children.set(area.parentId, [...(children.get(area.parentId) ?? []), area.id]);
  return topChannels(areas, types).map((channel) => {
    const under = new Set<string>();
    const stack = [channel.id];
    while (stack.length) {
      const id = stack.pop()!;
      if (under.has(id)) continue;
      under.add(id);
      stack.push(...(children.get(id) ?? []));
    }
    const openTasks = tasks.filter(
      (task) => task.areaId !== null && under.has(task.areaId) && !workIsClosed(types, task),
    ).length;
    return { id: channel.id, title: channel.title, openTasks };
  });
}
