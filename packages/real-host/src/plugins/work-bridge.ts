import type { Area, PersonalAppBridgeContext, Task, TaskInput } from "@align/contracts";
import type { SandboxHostHandlers } from "@align/plugin-kernel/host";

/** The slice of an open project a mounted app may read and write through. */
export interface AppWorkSource {
  tasks(): Promise<readonly Task[]>;
  areas(): Promise<readonly Area[]>;
  createTask(input: TaskInput): Promise<Task>;
}

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/** `channelId` and every node under it. */
function subtree(areas: readonly Area[], channelId: string): ReadonlySet<string> {
  const ids = new Set([channelId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const area of areas)
      if (area.parentId && ids.has(area.parentId) && !ids.has(area.id)) {
        ids.add(area.id);
        grew = true;
      }
  }
  return ids;
}

/**
 * `readWork` and `createTask` for one app call, against the project the
 * caller is on and the channel the app is mounted in. Without a project both
 * refuse rather than answer with an empty, plausible-looking result.
 */
export function appWorkHandlers(
  project: AppWorkSource | null,
  context: PersonalAppBridgeContext | undefined,
): SandboxHostHandlers {
  if (!project) {
    const refuse = (): never => {
      throw new Error("No project is open");
    };
    return { onReadWork: refuse, onCreateTask: refuse };
  }
  return {
    async onReadWork(_appId, query) {
      const channelId = str(query?.channelId) ?? str(context?.channelId);
      const status = str(query?.status);
      const [tasks, areas] = await Promise.all([project.tasks(), project.areas()]);
      const scope = channelId ? subtree(areas, channelId) : null;
      return tasks
        .filter((task) => (!scope || scope.has(task.areaId)) && (!status || task.status === status))
        .map((task) => ({
          id: task.id,
          title: task.title,
          status: task.status,
          channelId: task.areaId,
        }));
    },
    async onCreateTask(_appId, input) {
      const channelId = str(input.channelId) ?? str(context?.channelId);
      if (!channelId)
        throw new Error("createTask needs a channelId when the app is not in a channel");
      const areas = await project.areas();
      if (!areas.some((area) => area.id === channelId))
        throw new Error(`Unknown channel: ${channelId}`);
      const task = await project.createTask({
        title: input.title,
        areaId: channelId,
        ...(str(input.body) ? { goal: input.body!.trim() } : {}),
      });
      return { taskId: task.id };
    },
  };
}
