import type {
  Host,
  PreviewOpenInput,
  PreviewRuntimeStatus,
  PreviewSession,
  PreviewStatus,
} from "@align/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useHost } from "../host/context.js";
import { msg } from "../lib/i18n.js";

type TerminalStatus = Extract<PreviewRuntimeStatus, "stale" | "invalid" | "failed">;

export type PagePreviewState =
  | { readonly status: "opening" }
  | { readonly status: "ready"; readonly session: PreviewSession }
  | {
      readonly status: TerminalStatus;
      readonly session: PreviewSession;
      readonly message: string;
      readonly logs?: readonly string[];
      readonly releaseError?: string;
    }
  | { readonly status: "closed"; readonly session?: PreviewSession; readonly error?: string }
  | { readonly status: "error"; readonly message: string; readonly pendingRelease?: boolean };

const projectSource = { kind: "project" as const };
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

type PreviewHostPort = Pick<Host, "closePreview" | "previewStatus" | "project">;

async function confirmRelease(
  host: PreviewHostPort,
  session: PreviewSession,
  repoRoot: string,
): Promise<string | null> {
  try {
    const receipt = await host.closePreview?.(session.id, repoRoot);
    if (!receipt || receipt.id !== session.id) throw new Error(msg("预览退出结果未能确认"));
    return null;
  } catch (error) {
    try {
      const readback = await host.previewStatus?.(session.id, repoRoot);
      if (readback?.status === "exited") return null;
      return readback?.status === "unknown"
        ? msg("Host 无法确认这个预览是否已经退出")
        : messageOf(error);
    } catch {
      return messageOf(error);
    }
  }
}

interface DetachedRelease {
  host: PreviewHostPort;
  readonly session: PreviewSession;
  readonly repoRoot: string;
  attempt: number;
  lastError: string;
  inFlight: Promise<boolean> | null;
}

const detachedReleases = new Map<string, DetachedRelease>();

const detachedKey = (repoRoot: string, sessionId: string) => `${repoRoot}\u0000${sessionId}`;

async function attemptDetached(pending: DetachedRelease): Promise<boolean> {
  const key = detachedKey(pending.repoRoot, pending.session.id);
  if (pending.inFlight) return pending.inFlight;
  pending.inFlight = (async () => {
    const error = await confirmRelease(pending.host, pending.session, pending.repoRoot);
    if (!error) {
      detachedReleases.delete(key);
      return true;
    }
    pending.lastError = error;
    const project = await pending.host.project().catch(() => null);
    if (project && project.repoRoot !== pending.repoRoot) {
      // RealHost release owns the already-started close when its session changes project.
      detachedReleases.delete(key);
      return true;
    }
    return false;
  })();
  try {
    return await pending.inFlight;
  } finally {
    pending.inFlight = null;
  }
}

function scheduleDetached(pending: DetachedRelease) {
  const key = detachedKey(pending.repoRoot, pending.session.id);
  const retry = async () => {
    if (!detachedReleases.has(key) || (await attemptDetached(pending))) return;
    pending.attempt += 1;
    setTimeout(() => void retry(), Math.min(5000, 250 * 2 ** pending.attempt));
  };
  void retry();
}

function queueDetachedRelease(host: PreviewHostPort, session: PreviewSession, repoRoot: string) {
  const key = detachedKey(repoRoot, session.id);
  if (detachedReleases.has(key)) return;
  const pending: DetachedRelease = {
    host,
    session,
    repoRoot,
    attempt: 0,
    lastError: msg("预览退出结果未能确认"),
    inFlight: null,
  };
  detachedReleases.set(key, pending);
  scheduleDetached(pending);
}

export function pendingPreviewReleases() {
  return Object.freeze(
    [...detachedReleases.values()].map((pending) =>
      Object.freeze({
        sessionId: pending.session.id,
        repoRoot: pending.repoRoot,
        binding: pending.session.source.binding,
        lastError: pending.lastError,
      }),
    ),
  );
}

async function flushDetachedReleases(
  host: PreviewHostPort,
  repoRoot: string,
): Promise<string | null> {
  const pending = [...detachedReleases.values()].filter((entry) => entry.repoRoot === repoRoot);
  pending.forEach((entry) => (entry.host = host));
  await Promise.all(pending.map(attemptDetached));
  return pendingPreviewReleases().find((entry) => entry.repoRoot === repoRoot)?.lastError ?? null;
}

/** Owns one source-bound frame, polls Host truth, and confirms release after uncertain IPC. */
export function usePagePreview(
  resourceId: string,
  repoRoot: string,
  source: PreviewOpenInput["source"] = projectSource,
) {
  const host = useHost();
  const input = useMemo<PreviewOpenInput>(() => ({ resourceId, source }), [resourceId, source]);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PagePreviewState>({ status: "opening" });
  const live = useRef<PreviewSession | null>(null);

  const release = useCallback(
    async (session: PreviewSession): Promise<string | null> => {
      const error = await confirmRelease(host, session, repoRoot);
      if (!error && live.current === session) live.current = null;
      return error;
    },
    [host, repoRoot],
  );

  const close = useCallback(async (): Promise<boolean> => {
    const session = live.current;
    setState({ status: "closed", ...(session ? { session } : {}) });
    if (!session) return true;
    const error = await release(session);
    if (error) {
      setState({ status: "closed", session, error });
      return false;
    }
    return true;
  }, [release]);

  const reopen = useCallback(async (): Promise<boolean> => {
    const session = live.current;
    if (session) {
      const error = await release(session);
      if (error) {
        setState({ status: "closed", session, error });
        return false;
      }
    }
    setState({ status: "opening" });
    setAttempt((value) => value + 1);
    return true;
  }, [release]);

  useEffect(() => {
    let current = true;
    if (!host.openPreview || !host.closePreview || !host.previewStatus) {
      setState({ status: "error", message: msg("这个版本没有来源绑定的隔离预览宿主") });
      return () => {
        current = false;
      };
    }
    setState({ status: "opening" });
    void flushDetachedReleases(host, repoRoot).then((pendingError) => {
      if (!current) return;
      if (pendingError) {
        setState({
          status: "error",
          message: msg("上一个预览仍未确认退出：{0}", pendingError),
          pendingRelease: true,
        });
        return;
      }
      return host.openPreview!(input, repoRoot).then(
        (session) => {
          if (!current) return void queueDetachedRelease(host, session, repoRoot);
          live.current = session;
          setState({ status: "ready", session });
        },
        (error) => {
          if (current) setState({ status: "error", message: messageOf(error) });
        },
      );
    });
    return () => {
      current = false;
      const session = live.current;
      live.current = null;
      if (session) queueDetachedRelease(host, session, repoRoot);
    };
  }, [attempt, host, input, repoRoot]);

  useEffect(() => {
    if (state.status !== "ready" || !host.previewStatus) return;
    const session = state.session;
    let current = true;
    const check = async () => {
      let status: PreviewStatus;
      try {
        status = await host.previewStatus!(session.id, repoRoot);
      } catch (error) {
        status = {
          id: session.id,
          status: "failed",
          checkedAt: new Date().toISOString(),
          reason: messageOf(error),
          source: session.source,
        };
      }
      if (!current || status.status === "ready") return;
      const terminal: TerminalStatus =
        status.status === "stale" || status.status === "invalid" ? status.status : "failed";
      const message = status.reason ?? msg("预览来源已经不可用");
      setState({
        status: terminal,
        session,
        message,
        ...(status.logs?.length ? { logs: status.logs } : {}),
      });
      const releaseError = await release(session);
      if (current && releaseError)
        setState({
          status: terminal,
          session,
          message,
          releaseError,
          ...(status.logs?.length ? { logs: status.logs } : {}),
        });
    };
    void check();
    const timer = setInterval(() => void check(), 1000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [host, release, repoRoot, state]);

  return { state, close, reopen };
}
