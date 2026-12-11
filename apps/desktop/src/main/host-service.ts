import type {
  HostServiceAction,
  HostServiceLog,
  HostServiceReceipt,
  HostServiceStatus,
} from "@align/contracts";
import { redactDiagnosticText } from "@align/real-host";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";

type Observation = Pick<
  HostServiceStatus,
  "pid" | "version" | "startedAt" | "liveRuns" | "openProjects" | "error"
>;
export interface ServiceBackend {
  readonly mode: () => "standalone" | "embedded";
  inspect(): Promise<Observation>;
  start(): Promise<void>;
  stop(): Promise<{
    stopped: boolean;
    reason:
      | "not-running"
      | "active-runs"
      | "diagnostics-failed"
      | "stopped"
      | "stop-timeout"
      | "unsupported";
  }>;
  readonly logFile: () => string;
}

/** One desktop-owned lifecycle queue shared by every window. No native CLI settings are touched. */
export class HostService {
  #desired = true;
  #phase: "starting" | "stopping" | null = null;
  #error: string | null = null;
  #tail: Promise<unknown> = Promise.resolve();
  constructor(private readonly backend: ServiceBackend) {}

  get desiredRunning(): boolean {
    return this.#desired;
  }

  /** Initial window connections join lifecycle operations; a manual stop inhibits implicit spawn. */
  connection<T>(connect: () => Promise<T>): Promise<T> {
    return this.#serialize(async () => {
      if (!this.#desired)
        throw new Error("后台服务已手动停止，请在连接与诊断中启动 / Host manually stopped");
      return connect();
    });
  }

  async status(): Promise<HostServiceStatus> {
    const mode = this.backend.mode();
    const observed = await this.backend.inspect().catch((error: unknown): Observation => ({
      pid: null,
      version: null,
      startedAt: null,
      liveRuns: null,
      openProjects: null,
      error: redactDiagnosticText(error),
    }));
    return {
      ...observed,
      mode,
      desiredRunning: this.#desired,
      observedAt: new Date().toISOString(),
      idleExitMs: 10 * 60_000,
      error: this.#error ?? observed.error,
      phase:
        this.#phase ??
        (this.#error
          ? "error"
          : observed.error
            ? observed.pid
              ? "reconnecting"
              : "error"
            : observed.pid
              ? observed.liveRuns
                ? "running"
                : "idle"
              : "stopped"),
    };
  }

  control(action: HostServiceAction): Promise<HostServiceReceipt> {
    if (!["start", "stop", "restart"].includes(action)) throw new Error("Invalid service action");
    return this.#serialize(async () => {
      const before = await this.status();
      const receipt = async (accepted: boolean, reason: HostServiceReceipt["reason"]) => ({
        id: randomUUID(),
        action,
        accepted,
        reason,
        before,
        after: await this.status(),
      });
      if (before.mode !== "standalone") return receipt(false, "unsupported");
      if (action !== "start" && before.pid && before.liveRuns === null)
        return receipt(false, "diagnostics-failed");
      if (action !== "start" && (before.liveRuns ?? 0) > 0) return receipt(false, "active-runs");
      this.#error = null;
      try {
        if (action !== "start") {
          // Set this before socket closure wakes the renderer's reconnect path.
          this.#desired = false;
          this.#phase = "stopping";
          const result = await this.backend.stop();
          if (!result.stopped) {
            // An accepted shutdown can finish after the observation deadline.
            // Keep manual inhibition until Start, even when the PID is slow to exit.
            if (result.reason !== "stop-timeout") this.#desired = before.desiredRunning;
            this.#phase = null;
            if (result.reason === "stop-timeout")
              this.#error = "后台服务停止超时 / Host stop timed out";
            return receipt(false, result.reason);
          }
          if (action === "stop") {
            this.#phase = null;
            return receipt(true, result.reason);
          }
        }
        this.#desired = true;
        this.#phase = "starting";
        await this.backend.start();
        this.#phase = null;
        const after = await this.status();
        if (!after.pid || after.liveRuns === null)
          throw new Error(after.error ?? "Host readiness unavailable");
        return {
          id: randomUUID(),
          action,
          accepted: true,
          reason: action === "restart" ? "restarted" : before.pid ? "already-running" : "started",
          before,
          after,
        };
      } catch (error) {
        this.#phase = null;
        this.#error = redactDiagnosticText(error);
        return receipt(false, "failed");
      } finally {
        this.#phase = null;
      }
    });
  }

  /** A bounded snapshot, polled by the UI. Never accepts an arbitrary renderer path. */
  async log(): Promise<HostServiceLog> {
    const result = (text: string, truncated: boolean, available: boolean) => ({
      text,
      truncated,
      available,
      readAt: new Date().toISOString(),
    });
    const path = this.backend.logFile();
    let file;
    try {
      const before = await lstat(path);
      if (!before.isFile() || before.isSymbolicLink()) return result("", false, false);
      file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      const info = await file.stat();
      if (!info.isFile() || before.dev !== info.dev || before.ino !== info.ino)
        return result("", false, false);
      const max = 64 * 1024;
      const start = Math.max(0, info.size - max);
      const buffer = Buffer.alloc(Math.min(max, info.size));
      const { bytesRead } = await file.read(buffer, 0, buffer.length, start);
      let text = buffer.subarray(0, bytesRead).toString("utf8");
      // Drop the first partial line, before redacting, so a cut-off secret key
      // cannot leave an apparently unlabelled credential in the snapshot.
      if (start) text = text.includes("\n") ? text.slice(text.indexOf("\n") + 1) : "";
      text = redactDiagnosticText(text);
      text = text
        .split("\n")
        .map((line) => redactDiagnosticText(line))
        .join("\n");
      return result(text, start > 0, true);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return result("", false, false);
      throw new Error(redactDiagnosticText(error));
    } finally {
      await file?.close();
    }
  }

  #serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(operation, operation);
    this.#tail = result.catch(() => undefined);
    return result;
  }
}
