import { AsyncLocalStorage } from "node:async_hooks";
import { realpath } from "node:fs/promises";

const queues = new Map<string, Promise<void>>();
const ownership = new AsyncLocalStorage<{ root: string; active: boolean }>();

/** One in-process writer per real project, including nested domain operations. */
export async function withWorkWrite<T>(root: string, action: () => Promise<T>): Promise<T> {
  const key = await realpath(root);
  const current = ownership.getStore();
  if (current?.active && current.root === key) return action();
  const operation = (queues.get(key) ?? Promise.resolve()).then(async () => {
    const owner = { root: key, active: true };
    try {
      return await ownership.run(owner, action);
    } finally {
      // Descendant async work must join the queue after this operation finishes.
      owner.active = false;
    }
  });
  const settled = operation.then(
    () => undefined,
    () => undefined,
  );
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return operation;
}
