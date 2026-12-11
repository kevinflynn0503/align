import type { Host, HostConnectionState } from "@align/contracts";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

type ConnectionAwareHost = Host & {
  onConnectionChange?(listener: (state: HostConnectionState) => void): () => void;
  connectionState?(): Promise<HostConnectionState>;
};

const unprobed: HostConnectionState = {
  status: "connecting",
  repoRoot: null,
  retryable: true,
  reason: null,
  epoch: 0,
  changedAt: new Date(0).toISOString(),
};
const direct: HostConnectionState = { ...unprobed, status: "ready", retryable: false };
const ConnectionContext = createContext(direct);

const phase = { connecting: 0, ready: 1, disconnected: 2 } as const;

/** What a connection change does to the caches: stop every request, refresh what is on screen. */
export interface ConnectionCaches {
  cancelQueries(): Promise<unknown>;
  invalidateQueries(): Promise<unknown>;
}

class ConnectionCacheCoordinator {
  #latest = unprobed;
  #work = Promise.resolve();

  constructor(
    private readonly client: ConnectionCaches,
    private readonly publish: (state: HostConnectionState) => void,
    private readonly reconnect: () => Promise<unknown>,
  ) {}

  accept = (next: HostConnectionState) => {
    if (next.epoch < this.#latest.epoch) return;
    if (next.epoch === this.#latest.epoch) {
      if (phase[next.status] < phase[this.#latest.status]) return;
      if (
        next.status === this.#latest.status &&
        next.repoRoot === this.#latest.repoRoot &&
        next.reason === this.#latest.reason
      )
        return;
    }
    this.#latest = next;
    this.publish(next);
    this.#work = this.#work
      .catch(() => undefined)
      .then(async () => {
        if (next.status === "disconnected") {
          await this.client.cancelQueries();
          if (
            next.retryable &&
            this.#latest.epoch === next.epoch &&
            this.#latest.status === "disconnected"
          )
            await this.reconnect().catch(() => undefined);
        } else if (next.status === "connecting") await this.client.cancelQueries();
        else await this.client.invalidateQueries();
      });
  };
}

export function useHostConnection(): HostConnectionState {
  return useContext(ConnectionContext);
}

export function HostConnectionBridge({
  host,
  client,
  children,
}: {
  host: Host;
  client: ConnectionCaches;
  children: ReactNode;
}) {
  const aware = host as ConnectionAwareHost;
  const [state, setState] = useState(() => (aware.onConnectionChange ? unprobed : direct));
  useEffect(() => {
    if (!aware.onConnectionChange) return;
    const coordinator = new ConnectionCacheCoordinator(client, setState, () =>
      aware.platformDiagnostics ? aware.platformDiagnostics() : aware.project(),
    );
    const off = aware.onConnectionChange(coordinator.accept);
    void aware.connectionState?.().then(coordinator.accept);
    return off;
  }, [aware, client]);
  return <ConnectionContext.Provider value={state}>{children}</ConnectionContext.Provider>;
}
