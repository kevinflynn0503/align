import { Button, Segment } from "../../components/primitives.js";
import { useState } from "react";
import { msg } from "../../lib/i18n.js";
import { useAppUpdate } from "../../lib/desktop.js";
import {
  useHostService,
  useHostServiceLog,
  hostServiceReason,
  hostServicePhase,
  filterHostServiceLog,
  usePlatformConnection,
} from "../../store.js";

import { ROW } from "./row.js";

export function PlatformSettings() {
  const service = useHostService();
  const { platform, desktop } = service;
  const diagnostics = platform.diagnostics;
  const connection = platform.connection.status;
  const status =
    connection === "ready"
      ? msg("已连接")
      : connection === "connecting"
        ? msg("正在重新连接…")
        : msg("连接已断开");
  return (
    <>
      <ServiceControls service={service} />
      <div className={ROW}>
        <div className="min-w-0 flex-1">
          <p>{msg("Host 连接")}</p>
          <p className="min-w-0 truncate text-[11.5px] text-text-3">
            {platform.error ?? msg("断连时保留旧资料并标记状态，重连后重新读取当前项目")}
          </p>
        </div>
        <span className="shrink-0 whitespace-nowrap text-[12px] text-text-2">{status}</span>
        {connection !== "ready" && platform.connection.retryable && (
          <Button size="xs" onClick={() => void platform.retry()}>
            {msg("重试")}
          </Button>
        )}
      </div>
      {diagnostics && (
        <div className={ROW}>
          <div className="min-w-0 flex-1">
            <p>{msg("运行诊断")}</p>
            <p className="min-w-0 truncate text-[11.5px] text-text-3">
              {diagnostics.process.version} · PID {diagnostics.process.pid} · {diagnostics.logRef}
            </p>
          </div>
          <span className="max-w-[45%] shrink-0 truncate text-[12px] text-text-3">
            {diagnostics.project
              ? msg(
                  "{0} · {1} 个窗口 · {2} 个活动运行",
                  diagnostics.project.name,
                  diagnostics.project.sessions,
                  diagnostics.project.liveRuns,
                )
              : msg("尚未打开项目")}
          </span>
        </div>
      )}
      {desktop.settings && (
        <div className={ROW}>
          <div className="min-w-0 flex-1">
            <p>{msg("退出应用时停止后台服务")}</p>
            <p className="min-w-0 truncate text-[11.5px] text-text-3">
              {desktop.error
                ? msg("保存失败：{0}", desktop.error)
                : msg("退出时仅停止没有活动运行的 Host；活动运行会继续，重新打开时按需连接")}
            </p>
          </div>
          <Segment
            value={desktop.settings.stopHostOnQuit ? "on" : "off"}
            onChange={(value) => void desktop.set({ stopHostOnQuit: value === "on" })}
            items={[
              { value: "on", label: msg("开") },
              { value: "off", label: msg("关") },
            ]}
          />
          {desktop.saving && (
            <span className="shrink-0 whitespace-nowrap text-[11px] text-text-3">
              {msg("保存中…")}
            </span>
          )}
        </div>
      )}
    </>
  );
}

export function ServiceControls({ service }: { service: ReturnType<typeof useHostService> }) {
  const [showLog, setShowLog] = useState(false);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("all");
  const log = useHostServiceLog(showLog);
  const state = service.status;
  if (!service.available)
    return (
      <div className={ROW}>
        <p className="min-w-0 truncate text-[12px] text-text-3">
          {msg("后台服务控制与日志仅在桌面应用中可用")}
        </p>
      </div>
    );
  const working = service.busy || state?.phase === "starting" || state?.phase === "stopping";
  const protectedRun = state?.liveRuns === null || (state?.liveRuns ?? 0) > 0;
  const unsupported = state?.mode === "embedded";
  const text = filterHostServiceLog(log.snapshot?.text ?? "", query, level);
  return (
    <>
      <div className={ROW}>
        <div className="min-w-0 flex-1">
          <p className="min-w-0 truncate">{msg("本地后台服务")}</p>
          <p className="min-w-0 truncate text-[11.5px] text-text-3">
            {state?.error ??
              service.error ??
              (unsupported
                ? msg("内嵌调试模式不支持后台服务控制")
                : state?.desiredRunning === false
                  ? msg("已手动停止，点击启动后才会重新连接")
                  : msg("没有窗口连接且没有活动运行时，服务空闲十分钟后退出"))}
          </p>
        </div>
        <span className="shrink-0 whitespace-nowrap text-[12px] text-text-2">
          {state ? hostServicePhase(state.phase) : msg("正在读取…")}
        </span>
        <Button
          size="xs"
          disabled={working || unsupported || !state}
          onClick={() => void service.refresh()}
        >
          {msg("刷新状态")}
        </Button>
      </div>
      <div className={ROW}>
        <p className="min-w-0 flex-1 truncate text-[12px] text-text-3">
          {state?.liveRuns == null
            ? msg("活动运行尚未确认")
            : msg("所有项目：{0} 个活动运行", String(state.liveRuns))}
        </p>
        <Button
          size="xs"
          disabled={working || unsupported || !state || Boolean(state.pid)}
          onClick={() => void service.control("start")}
        >
          {msg("启动服务")}
        </Button>
        <Button
          size="xs"
          disabled={working || unsupported || !state?.pid || protectedRun}
          onClick={() => void service.control("stop")}
        >
          {msg("停止服务")}
        </Button>
        <Button
          size="xs"
          disabled={working || unsupported || !state?.pid || protectedRun}
          onClick={() => void service.control("restart")}
        >
          {msg("重启服务")}
        </Button>
      </div>
      {service.receipt && (
        <p role="status" className="min-w-0 truncate py-2 text-[12px] text-text-3">
          {hostServiceReason(service.receipt)}
        </p>
      )}
      <div className={ROW}>
        <p className="min-w-0 flex-1 truncate text-[12px] text-text-3">
          {msg("仅显示此应用 Host 日志的最近 64 KB，已隐藏凭据与提示词")}
        </p>
        <Button size="xs" onClick={() => setShowLog(!showLog)}>
          {showLog ? msg("收起日志") : msg("查看服务日志")}
        </Button>
      </div>
      {showLog && (
        <div className="min-w-0 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <input
              aria-label={msg("搜索服务日志")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              className="h-[var(--row)] min-w-0 flex-1 truncate rounded-md border border-line-1 bg-panel px-2 text-[12px]"
            />
            <select
              aria-label={msg("日志级别")}
              value={level}
              onChange={(event) => setLevel(event.currentTarget.value)}
              className="h-[var(--row)] shrink-0 whitespace-nowrap rounded-md border border-line-1 bg-panel px-2 text-[12px]"
            >
              <option value="all">{msg("全部级别")}</option>
              <option value="error">ERROR</option>
              <option value="warn">WARN</option>
              <option value="info">INFO</option>
              <option value="debug">DEBUG</option>
            </select>
          </div>
          {log.error && (
            <p role="alert" className="min-w-0 truncate text-[12px] text-text-3">
              {log.error}
            </p>
          )}
          <pre
            aria-label={msg("服务日志")}
            className="mt-2 max-h-72 min-w-0 overflow-auto whitespace-pre-wrap break-words rounded-md bg-block p-3 font-mono text-[11px] text-text-2"
          >
            {text || (log.snapshot?.available ? msg("没有匹配的日志") : msg("尚无服务日志"))}
          </pre>
        </div>
      )}
    </>
  );
}

/** Version facts only; an update button appears only after the shell exposes a real updater. */
export function AboutSettings() {
  const platform = usePlatformConnection();
  const update = useAppUpdate();
  const version = update?.version ?? platform.diagnostics?.process.version ?? "—";
  const state = update?.state;
  const line = !update
    ? msg("在桌面应用里可以检查和安装更新")
    : state?.kind === "checking"
      ? msg("正在检查…")
      : state?.kind === "latest"
        ? msg("已是最新版本")
        : state?.kind === "available"
          ? msg("有新版本 {0}，点击下载后可重启更新", state.version)
          : state?.kind === "blocked"
            ? msg("更新需要先把 Align 移到“应用程序”文件夹，再重新打开")
            : state?.kind === "downloading"
              ? msg("正在下载 {0}（{1}%）", state.version, state.percent)
              : state?.kind === "ready"
                ? !update?.auto && state.installsOnQuit
                  ? msg("新版本 {0} 已交给系统安装，下次退出 Align 时生效", state.version)
                  : msg("新版本 {0} 已下载，重启后生效", state.version)
                : state?.kind === "error"
                  ? msg("检查失败：{0}", state.message)
                  : state?.kind === "unavailable"
                    ? msg("开发版本不检查更新")
                    : msg("尚未检查");
  return (
    <>
      <div className={ROW}>
        <div className="min-w-0">
          <p>Align</p>
          <p className="text-[11.5px] text-text-3">{msg("本机项目与 Agent 工作台")}</p>
        </div>
        <span className="shrink-0 whitespace-nowrap font-mono text-[12px] text-text-2">
          {version}
        </span>
      </div>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("应用更新")}</p>
          <p className="min-w-0 truncate text-[11.5px] text-text-3">{line}</p>
          {state?.kind === "ready" && state.notes && (
            <p className="mt-1 whitespace-pre-line text-[11.5px] text-text-3">{state.notes}</p>
          )}
        </div>
        {update && state?.kind === "ready" ? (
          <Button variant="primary" size="sm" onClick={update.install}>
            {msg("重启以更新")}
          </Button>
        ) : update && state?.kind === "available" ? (
          <Button variant="primary" size="sm" onClick={update.download}>
            {msg("下载")}
          </Button>
        ) : update && state?.kind !== "unavailable" && state?.kind !== "blocked" ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={state?.kind === "checking" || state?.kind === "downloading"}
            onClick={update.check}
          >
            {msg("检查更新")}
          </Button>
        ) : null}
      </div>
      {update?.host && (
        <div className={ROW}>
          <p role="status" className="min-w-0 flex-1 truncate text-[11.5px] text-text-3">
            {msg(
              "后台服务仍是 {0}，{1} 个运行中的任务结束后切换到新版本",
              update.host.version,
              update.host.liveRuns,
            )}
          </p>
        </div>
      )}
      {update && state?.kind !== "unavailable" && (
        <div className={ROW}>
          <div className="min-w-0">
            <p>{msg("自动更新")}</p>
            <p className="text-[11.5px] text-text-3">
              {msg("启动时和每 6 小时检查一次，在后台下载，重启后生效")}
            </p>
          </div>
          <Segment
            value={update.auto ? "on" : "off"}
            onChange={(v) => update.setAuto(v === "on")}
            items={[
              { value: "on", label: msg("开") },
              { value: "off", label: msg("关") },
            ]}
          />
        </div>
      )}
      <div className={ROW}>
        <div className="min-w-0">
          <p className="mb-1 min-w-0 truncate">{msg("开源与许可")}</p>
          <p className="text-[11.5px] text-text-3">
            {msg("Align 随包附带本地执行引擎与第三方开源许可归属文档。")}
          </p>
        </div>
        <a
          className="shrink-0 whitespace-nowrap text-[12px] text-purple hover:underline"
          href="https://github.com/kevinflynn0503/align"
          target="_blank"
          rel="noreferrer"
        >
          GitHub
        </a>
      </div>
    </>
  );
}
