import { realpathSync } from "node:fs";
import { resolve } from "node:path";

export type PreviewLeaseState = "pending" | "active";

export interface PreviewReservation {
  readonly id: string;
  readonly workspaceId: string | null;
  readonly workspacePath: string;
  readonly openedAt: string;
}

export interface PreviewLeaseSnapshot extends PreviewReservation {
  readonly state: PreviewLeaseState;
  readonly sessionId: string | null;
}

interface MutableLease extends PreviewReservation {
  state: PreviewLeaseState;
  sessionId: string | null;
}

export function normalizePreviewWorkspacePath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}

/** Private mutable lease authority with immutable projections for workspace cleanup. */
export class PreviewLeaseBook {
  readonly #leases = new Map<string, MutableLease>();
  #next = 0;
  #cleanup = false;

  reserve(workspaceId: string | null, workspacePath: string): PreviewReservation {
    if (this.#cleanup) {
      const error = new Error("preview_cleanup_in_progress: 工作区正在清理，请稍后重试预览。");
      Object.assign(error, { code: "preview_cleanup_in_progress" });
      throw error;
    }
    const lease: MutableLease = {
      id: `preview-reservation-${++this.#next}`,
      workspaceId,
      workspacePath: normalizePreviewWorkspacePath(workspacePath),
      openedAt: new Date().toISOString(),
      state: "pending",
      sessionId: null,
    };
    this.#leases.set(lease.id, lease);
    return Object.freeze({
      id: lease.id,
      workspaceId: lease.workspaceId,
      workspacePath: lease.workspacePath,
      openedAt: lease.openedAt,
    });
  }

  activate(reservation: PreviewReservation, sessionId: string): void {
    const lease = this.#leases.get(reservation.id);
    if (!lease || lease.state !== "pending") throw new Error("预览占用已失效，请重试。");
    lease.state = "active";
    lease.sessionId = sessionId;
  }

  releaseReservation(reservation: PreviewReservation): void {
    this.#leases.delete(reservation.id);
  }

  releaseSession(sessionId: string): void {
    for (const [id, lease] of this.#leases)
      if (lease.sessionId === sessionId) this.#leases.delete(id);
  }

  leasedWorkspacePaths(): readonly string[] {
    return Object.freeze([
      ...new Set([...this.#leases.values()].map((lease) => lease.workspacePath)),
    ]);
  }

  isLeased(path: string): boolean {
    return this.leasedWorkspacePaths().includes(normalizePreviewWorkspacePath(path));
  }

  snapshots(): readonly PreviewLeaseSnapshot[] {
    return Object.freeze(
      [...this.#leases.values()].map((lease) =>
        Object.freeze({
          id: lease.id,
          workspaceId: lease.workspaceId,
          workspacePath: lease.workspacePath,
          openedAt: lease.openedAt,
          state: lease.state,
          sessionId: lease.sessionId,
        }),
      ),
    );
  }

  async withCleanupGuard<T>(
    action: (isLeased: (path: string) => boolean) => Promise<T>,
  ): Promise<T> {
    if (this.#cleanup) throw new Error("preview_cleanup_in_progress: 工作区清理已经在进行中。");
    this.#cleanup = true;
    let active = true;
    const isLeased = (path: string) => {
      if (!active || !this.#cleanup)
        throw new Error("preview_cleanup_guard_expired: 工作区清理查询已失效。");
      return this.isLeased(path);
    };
    try {
      return await action(isLeased);
    } finally {
      active = false;
      this.#cleanup = false;
    }
  }

  clear(): void {
    this.#leases.clear();
  }
}
