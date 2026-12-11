export interface HostConnectionState {
  readonly status: "connecting" | "ready" | "disconnected";
  readonly repoRoot: string | null;
  readonly retryable: boolean;
  readonly reason: string | null;
  /** Monotonic per-window connection attempt; every attempt has one terminal state. */
  readonly epoch: number;
  readonly changedAt: string;
}

export interface PlatformDiagnostics {
  readonly status: "ready";
  readonly protocolVersion: number;
  /** Observed on the Host machine; absent on older or non-machine Hosts. */
  readonly machine?: {
    readonly hostname: string;
    readonly platform: string;
    readonly arch: string;
  };
  readonly process: {
    readonly pid: number;
    readonly version: string;
    readonly startedAt: string;
    readonly mode: "standalone" | "embedded";
  };
  readonly project: {
    readonly id: string;
    readonly name: string;
    readonly repoRoot: string;
    readonly sessions: number;
    readonly liveRuns: number;
  } | null;
  readonly openProjects: number;
  /** Executing or waiting runs across all open projects. */
  readonly liveRuns: number;
  /** Stable reference only; diagnostics never return log contents or credentials. */
  readonly logRef: "host.log";
}
