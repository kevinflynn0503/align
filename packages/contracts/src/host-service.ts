/** Machine-owned desktop service control; these are not project Host methods. */
export type HostServicePhase =
  "idle" | "starting" | "running" | "stopped" | "stopping" | "reconnecting" | "error";
export type HostServiceAction = "start" | "stop" | "restart";
export interface HostServiceStatus {
  readonly phase: HostServicePhase;
  readonly desiredRunning: boolean;
  readonly pid: number | null;
  readonly version: string | null;
  readonly startedAt: string | null;
  readonly liveRuns: number | null;
  readonly openProjects: number | null;
  readonly observedAt: string;
  readonly error: string | null;
  readonly mode: "standalone" | "embedded";
  readonly idleExitMs: number;
}
export interface HostServiceReceipt {
  readonly id: string;
  readonly action: HostServiceAction;
  readonly accepted: boolean;
  readonly reason:
    | "started"
    | "stopped"
    | "restarted"
    | "already-running"
    | "not-running"
    | "active-runs"
    | "diagnostics-failed"
    | "stop-timeout"
    | "unsupported"
    | "failed";
  readonly before: HostServiceStatus;
  readonly after: HostServiceStatus;
}
export interface HostServiceLog {
  readonly text: string;
  readonly truncated: boolean;
  readonly readAt: string;
  readonly available: boolean;
}

/** Only the authenticated process RPC exposes this control operation. */
export interface HostIdleShutdownReceipt {
  readonly status: "busy" | "accepted";
  readonly liveRuns: number;
}
