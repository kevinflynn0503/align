import type { Run } from "@align/contracts";
import { createHash } from "node:crypto";
import { ImmutableFiles } from "../../work/immutable-files.js";
import type { RunStore } from "../../work/run-store.js";

export interface SupervisionDelivery {
  readonly id: string;
  readonly snapshotRevision: string;
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function runIdFor(id: string): string {
  if (!id || id.length > 200) throw new Error("INVALID_SUPERVISION_DELIVERY");
  const value = hash(`align-supervision:${id}`);
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-5${value.slice(13, 16)}-8${value.slice(17, 20)}-${value.slice(20, 32)}`;
}
const pathFor = (id: string) => `supervision-requests/${runIdFor(id)}.json`;

/** A stable request binds one logical supervision Run; its state stays in RunStore. */
export async function prepareSupervisionDelivery(
  store: RunStore,
  agentId: string,
  text: string,
  delivery: SupervisionDelivery,
): Promise<{ runId: string; existing: Run | undefined }> {
  if (!delivery.snapshotRevision) throw new Error("INVALID_SUPERVISION_DELIVERY");
  const runId = runIdFor(delivery.id);
  const request = JSON.stringify({
    version: 1,
    id: delivery.id,
    runId,
    agentId,
    snapshotRevision: delivery.snapshotRevision,
    textHash: hash(text),
  });
  const saved = await new ImmutableFiles(store.dir).create(pathFor(delivery.id), request);
  if (saved !== request) throw new Error("SUPERVISION_REQUEST_CONFLICT");
  const existing = store.runs.get(runId);
  if (existing && (existing.agentId !== agentId || existing.purpose !== "supervision"))
    throw new Error("SUPERVISION_REQUEST_CONFLICT");
  return { runId, existing };
}

/** A persisted Run is an accepted request, including an interrupted one after restart. */
export async function readSupervisionDelivery(store: RunStore, id: string): Promise<Run | null> {
  const saved = await new ImmutableFiles(store.dir).read(pathFor(id));
  if (!saved) return null;
  const request = JSON.parse(saved);
  const runId = runIdFor(id);
  if (request.version !== 1 || request.id !== id || request.runId !== runId)
    throw new Error("INVALID_SUPERVISION_DELIVERY");
  const run = store.runs.get(runId);
  if (run && (run.agentId !== request.agentId || run.purpose !== "supervision"))
    throw new Error("SUPERVISION_REQUEST_CONFLICT");
  return run ?? null;
}
