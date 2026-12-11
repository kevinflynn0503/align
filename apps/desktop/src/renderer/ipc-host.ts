import {
  HOST_METHODS,
  hostCallForwards,
  type Change,
  type Host,
  type HostConnectionState,
  type TimelineEvent,
  type PickedPdfMaterial,
} from "@align/contracts";

import type { AlignBridge } from "../preload/index.js";

declare global {
  interface Window {
    alignHost: AlignBridge;
  }
}

/**
 * `Host` over the preload bridge. Every named call is a forward generated from
 * the one `HOST_METHODS` list, so a method added to `Host` cannot be missing
 * here; what stays written out is what the bridge answers itself (the pickers,
 * a second window) and the two members with a channel of their own.
 */
export function createIpcHost(bridge: AlignBridge): Host & {
  pickDirectory(): Promise<string | null>;
  pickSkillArchive(): Promise<string | null>;
  pickPdfMaterial(): Promise<PickedPdfMaterial | null>;
  openProjectWindow(root: string): Promise<void>;
  onConnectionChange(listener: (state: HostConnectionState) => void): () => void;
  connectionState(): Promise<HostConnectionState>;
} {
  return {
    ...hostCallForwards(HOST_METHODS, (method, args) => bridge.call(method, [...args])),
    openProjectWindow: (root: string) => bridge.openProjectWindow(root),
    subscribe: (listener) => bridge.onChange((c) => listener(c as Change)),
    onConnectionChange: (listener) => bridge.onConnectionChange(listener),
    connectionState: () => bridge.connectionState(),
    runStream(runId) {
      return {
        [Symbol.asyncIterator]() {
          const queue: TimelineEvent[] = [];
          let ended = false;
          let failure: Error | null = null;
          let wake: (() => void) | null = null;
          const stop = bridge.startStream(
            crypto.randomUUID(),
            runId,
            (e) => {
              if (ended) return;
              queue.push(e as TimelineEvent);
              wake?.();
            },
            (error) => {
              if (ended) return;
              failure = error ? new Error(error) : null;
              ended = true;
              wake?.();
            },
          );
          return {
            async next(): Promise<IteratorResult<TimelineEvent>> {
              while (queue.length === 0 && !ended) await new Promise<void>((r) => (wake = r));
              wake = null;
              if (queue.length) return { value: queue.shift()!, done: false };
              if (failure) throw failure;
              return { value: undefined, done: true };
            },
            async return(): Promise<IteratorResult<TimelineEvent>> {
              ended = true;
              failure = null;
              queue.length = 0;
              stop();
              wake?.();
              return { value: undefined, done: true };
            },
          };
        },
      };
    },
    pickDirectory: () => bridge.pickDirectory(),
    pickSkillArchive: () => bridge.pickSkillArchive(),
    pickPdfMaterial: () => bridge.pickPdfMaterial(),
  };
}
