import type {
  HostServicePhase,
  HostServiceAction,
  HostServiceLog,
  HostServiceReceipt,
  HostServiceStatus,
} from "@align/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { desktopBridge, useDesktopSettings } from "../lib/desktop.js";
import { msg } from "../lib/i18n.js";
import { usePlatformConnection } from "./platform-connection.js";

export { usePlatformConnection } from "./platform-connection.js";

export function hostServiceReason(receipt: HostServiceReceipt): string {
  switch (receipt.reason) {
    case "active-runs":
      return msg("后台仍有操作，服务保持运行");
    case "diagnostics-failed":
      return msg("无法确认所有项目的运行状态，服务保持运行");
    case "stop-timeout":
      return msg("停止尚未确认，请刷新状态");
    case "unsupported":
      return msg("服务不支持安全停机，请在没有活动运行时手动退出旧服务后升级");
    case "failed":
      return receipt.after.error ?? msg("服务操作失败");
    case "already-running":
      return msg("后台服务已在运行");
    case "not-running":
      return msg("后台服务已停止");
    case "started":
      return msg("后台服务已启动");
    case "stopped":
      return msg("后台服务已停止");
    case "restarted":
      return msg("后台服务已重启");
  }
}

/** Desktop machine state stays independent of a project's stopped RPC connection. */
export function useHostService() {
  const bridge = desktopBridge();
  const desktop = useDesktopSettings();
  const platform = usePlatformConnection();
  const retryConnection = platform.retry;
  const available = Boolean(
    bridge?.hostServiceStatus && bridge.controlHostService && bridge.hostServiceLog,
  );
  const [status, setStatus] = useState<HostServiceStatus | null>(null);
  const [receipt, setReceipt] = useState<HostServiceReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const lifetime = useRef({ live: true });
  const refresh = useCallback(async () => {
    if (!bridge?.hostServiceStatus) return;
    const request = ++generation.current;
    try {
      const confirmed = await bridge.hostServiceStatus();
      if (!lifetime.current.live || request !== generation.current) return;
      setStatus(confirmed);
      setError(null);
    } catch (cause) {
      if (lifetime.current.live && request === generation.current)
        setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [bridge]);
  useEffect(() => {
    if (!available) return;
    const mounted = lifetime.current;
    mounted.live = true;
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => {
      clearInterval(timer);
      mounted.live = false;
    };
  }, [available, refresh]);
  const control = useCallback(
    async (action: HostServiceAction) => {
      if (!bridge?.controlHostService || busy) return;
      setBusy(true);
      setError(null);
      try {
        const confirmed = await bridge.controlHostService(action);
        setReceipt(confirmed);
        // The receipt is retained; a fresh observation determines the current UI.
        await refresh();
        if (confirmed.accepted && action !== "stop") await retryConnection();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setBusy(false);
      }
    },
    [bridge, busy, refresh, retryConnection],
  );
  return { available, status, receipt, error, busy, refresh, control, desktop, platform };
}

export function useHostServiceLog(enabled: boolean) {
  const bridge = desktopBridge();
  const [snapshot, setSnapshot] = useState<HostServiceLog | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !bridge?.hostServiceLog) return;
    let live = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const value = await bridge.hostServiceLog!();
        if (live) {
          setSnapshot(value);
          setError(null);
        }
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        pending = false;
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [bridge, enabled]);
  return { snapshot, error };
}

export function hostServicePhase(phase: HostServicePhase): string {
  switch (phase) {
    case "idle":
      return msg("空闲");
    case "starting":
      return msg("正在启动");
    case "running":
      return msg("正在运行");
    case "stopped":
      return msg("已停止");
    case "stopping":
      return msg("正在停止");
    case "reconnecting":
      return msg("正在重新连接…");
    case "error":
      return msg("服务异常");
  }
}

export function filterHostServiceLog(text: string, query: string, level: string): string {
  return text
    .split("\n")
    .filter((line) => {
      if (!line.toLocaleLowerCase().includes(query.toLocaleLowerCase())) return false;
      if (level === "all") return true;
      try {
        return String(JSON.parse(line).level ?? "").toLowerCase() === level;
      } catch {
        return new RegExp(`\\b${level}\\b`, "i").test(line);
      }
    })
    .join("\n");
}
