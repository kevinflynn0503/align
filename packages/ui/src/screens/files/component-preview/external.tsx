import {
  isPreviewMessage,
  type ContextResource,
  type PreviewMessage,
  type PreviewOpenInput,
  type PreviewSession,
} from "@align/contracts";
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconCode,
  IconExternalLink,
  IconPlayerStop,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { Button, IconButton } from "../../../components/primitives.js";
import { msg } from "../../../lib/i18n.js";
import { usePagePreview } from "../../../store/preview.js";

export const hasExternalPreview = (resource: ContextResource | undefined) =>
  Boolean(
    resource &&
    (resource.path.toLowerCase().endsWith(".html") ||
      resource.preview?.kind === "component" ||
      resource.preview?.kind === "dev-server"),
  );

const safeExternal = (url: string) => /^https?:/.test(url);
type PreviewNotice = Extract<
  PreviewMessage,
  { readonly type: "external" | "error" | "resource_error" }
>;
const projectSource = { kind: "project" as const };

const modeLabel = (session: PreviewSession) => {
  const mode = session.source.binding.mode;
  return mode === "example"
    ? msg("示例数据")
    : mode === "review"
      ? msg("受检候选")
      : msg("正式项目");
};

const versionLabel = (session: PreviewSession) => {
  const version = session.source.binding.version;
  return version.kind === "review"
    ? `${version.candidateCommit.slice(0, 8)} · ${version.targetBranch}`
    : `${version.head.slice(0, 8)}${version.branch ? ` · ${version.branch}` : ""}`;
};

function SourceBadges({ session }: { session: PreviewSession }) {
  const version = session.source.binding.version;
  const origin = session.source.binding.workspace?.origin;
  const dirty =
    version.dirtyPaths.length > 0 || Boolean(origin?.included && origin.uncommittedPaths.length);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="shrink-0 whitespace-nowrap rounded-md bg-block px-2 py-1 text-[10.5px] text-text-2">
        {modeLabel(session)}
      </span>
      <span className="shrink-0 whitespace-nowrap rounded-md bg-block px-2 py-1 font-mono text-[10.5px] text-text-2">
        {versionLabel(session)}
      </span>
      {dirty && (
        <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-yellow px-2 py-1 text-[10.5px] text-text-2">
          {msg("包含未提交状态")}
        </span>
      )}
      {session.runtime?.kind === "component-bundle" && (
        <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-green px-2 py-1 text-[10.5px] text-text-2">
          {msg("受控 TSX 编译")}
        </span>
      )}
      {session.runtime?.kind === "dev-server" && (
        <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-green px-2 py-1 text-[10.5px] text-text-2">
          {msg("项目开发服务")}
        </span>
      )}
      <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-green px-2 py-1 text-[10.5px] text-text-2">
        {msg("真实 loopback 服务")}
      </span>
    </div>
  );
}

export function ExternalPagePreview({
  resource,
  repoRoot,
  source = projectSource,
  onShowSource,
  onBack,
}: {
  resource: ContextResource;
  repoRoot: string;
  source?: PreviewOpenInput["source"];
  onShowSource?: () => void;
  onBack?: () => void;
}) {
  const preview = usePagePreview(resource.id, repoRoot, source);
  const frame = useRef<HTMLIFrameElement>(null);
  const [pageReady, setPageReady] = useState(false);
  const [location, setLocation] = useState("");
  const [notice, setNotice] = useState<PreviewNotice | null>(null);
  const [departure, setDeparture] = useState(false);
  const bridgeLoads = useRef(0);
  const acknowledgedLoads = useRef(0);
  const loadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLeave = useRef<(() => void) | null>(null);
  const session = preview.state.status === "ready" ? preview.state.session : null;
  const remembered = "session" in preview.state ? (preview.state.session ?? null) : null;
  const sessionId = session?.id;
  const requestedMode =
    source.kind === "review"
      ? msg("受检候选")
      : resource.path.startsWith(".work/examples/")
        ? msg("示例数据")
        : msg("正式项目");
  const componentBuild = resource.preview?.kind === "component";
  const devServer = resource.preview?.kind === "dev-server";

  const leave = async (action: () => void) => {
    pendingLeave.current = action;
    if (!(await preview.close())) return;
    pendingLeave.current = null;
    action();
  };

  const retryExit = async () => {
    if (!(await preview.close())) return;
    const action = pendingLeave.current;
    pendingLeave.current = null;
    action?.();
  };

  useEffect(() => {
    if (!sessionId) return;
    setPageReady(false);
    setLocation("");
    setNotice(null);
    setDeparture(false);
    bridgeLoads.current = 0;
    acknowledgedLoads.current = 0;
  }, [sessionId]);

  useEffect(() => {
    if (!session) return;
    const receive = (event: MessageEvent) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== "null" ||
        !isPreviewMessage(event.data, session.channel)
      )
        return;
      const message = event.data;
      if (message.type === "ready") {
        bridgeLoads.current += 1;
        if (loadTimer.current) {
          clearTimeout(loadTimer.current);
          loadTimer.current = null;
          acknowledgedLoads.current = bridgeLoads.current;
        }
        setPageReady(true);
      }
      if (message.type === "navigate") {
        const prefix = `/preview/${session.id}/`;
        setLocation(message.path.startsWith(prefix) ? message.path.slice(prefix.length) : "");
      }
      if (
        message.type === "external" ||
        message.type === "error" ||
        message.type === "resource_error"
      )
        setNotice(message);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [session]);

  useEffect(
    () => () => {
      if (loadTimer.current) clearTimeout(loadTimer.current);
    },
    [],
  );

  const loaded = () => {
    if (!session) return;
    if (loadTimer.current) clearTimeout(loadTimer.current);
    if (bridgeLoads.current > acknowledgedLoads.current) {
      acknowledgedLoads.current = bridgeLoads.current;
      return;
    }
    loadTimer.current = setTimeout(() => {
      if (bridgeLoads.current > acknowledgedLoads.current) {
        acknowledgedLoads.current = bridgeLoads.current;
        return;
      }
      setDeparture(true);
      void preview.close();
      loadTimer.current = null;
    }, 150);
  };

  if (preview.state.status === "opening")
    return (
      <div role="status" className="px-5 py-4 text-[12.5px] text-text-3">
        {devServer
          ? msg("正在启动{0}的项目开发服务…", requestedMode)
          : componentBuild
            ? msg("正在编译并启动{0}的组件预览…", requestedMode)
            : msg("正在启动{0}的真实 loopback 预览…", requestedMode)}
      </div>
    );

  if (preview.state.status === "error")
    return (
      <section aria-label={msg("隔离页面预览")} className="h-full">
        <div role="alert" className="grid h-full place-items-center px-6">
          <div className="flex max-w-[480px] flex-col items-center text-center">
            <IconAlertTriangle size={20} className="text-red" />
            <p className="mt-3 text-[13.5px] font-medium text-text-1">
              {devServer
                ? msg("无法启动这个项目开发服务")
                : componentBuild
                  ? msg("无法编译这个组件")
                  : msg("无法运行这个页面")}
            </p>
            <p className="mt-1 max-w-full truncate font-mono text-[10.5px] text-text-3">
              {msg("来源：{0}", resource.path)}
            </p>
            <div className="mt-2 flex items-center gap-1.5">
              <span className="shrink-0 whitespace-nowrap rounded-md bg-block px-2 py-1 text-[10.5px] text-text-2">
                {requestedMode}
              </span>
              <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-green px-2 py-1 text-[10.5px] text-text-2">
                {devServer
                  ? msg("已登记项目脚本")
                  : componentBuild
                    ? msg("受控 TSX 编译")
                    : msg("真实 loopback 服务")}
              </span>
            </div>
            <p className="mt-1 break-words text-[12.5px] leading-[1.6] text-text-3">
              {preview.state.message}
            </p>
            <div className="mt-4 flex gap-2">
              <Button size="sm" onClick={preview.reopen}>
                {msg("重试")}
              </Button>
              {onShowSource && !preview.state.pendingRelease && (
                <Button size="sm" variant="ghost" onClick={onShowSource}>
                  {msg("查看源码")}
                </Button>
              )}
              {onBack && !preview.state.pendingRelease && (
                <Button size="sm" variant="ghost" onClick={onBack}>
                  {msg("返回审查")}
                </Button>
              )}
            </div>
          </div>
        </div>
      </section>
    );

  if (
    preview.state.status === "stale" ||
    preview.state.status === "invalid" ||
    preview.state.status === "failed"
  )
    return (
      <section aria-label={msg("隔离页面预览")} className="grid h-full place-items-center px-6">
        <div className="flex max-w-[560px] flex-col items-center gap-3 text-center">
          <IconAlertTriangle size={20} className="text-amber" />
          <p role="status" className="text-[13.5px] font-medium text-text-1">
            {preview.state.status === "stale"
              ? msg("预览来源已过期")
              : preview.state.status === "invalid"
                ? msg("预览来源已失效")
                : msg("预览服务已失效")}
          </p>
          <SourceBadges session={preview.state.session} />
          <p className="break-words text-[12.5px] leading-[1.6] text-text-3">
            {preview.state.message}
          </p>
          {preview.state.logs?.length && (
            <pre className="max-h-32 w-full overflow-auto rounded-md bg-block p-2 text-left font-mono text-[10.5px] text-text-2">
              {preview.state.logs.join("\n")}
            </pre>
          )}
          {preview.state.releaseError && (
            <p role="alert" className="text-[12px] text-red">
              {msg("退出状态未能确认：{0}", preview.state.releaseError)}
            </p>
          )}
          {preview.state.releaseError ? (
            <Button size="sm" onClick={() => void retryExit()}>
              {msg("重试退出")}
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void preview.reopen()}>
                {msg("按当前来源重新打开")}
              </Button>
              {onBack && (
                <Button size="sm" variant="ghost" onClick={onBack}>
                  {msg("返回审查")}
                </Button>
              )}
            </div>
          )}
        </div>
      </section>
    );

  if (preview.state.status === "closed")
    return (
      <section
        aria-label={msg("隔离页面预览")}
        className="grid h-full place-items-center px-6 text-center"
      >
        <div role="status">
          <p className="text-[13.5px] font-medium text-text-1">
            {departure ? msg("页面离开允许来源，预览已退出") : msg("预览已退出")}
          </p>
          {remembered && <SourceBadges session={remembered} />}
          {preview.state.error && (
            <div role="alert" className="mt-3 text-[12px] text-red">
              <p>{msg("页面已关闭，连接释放失败：{0}", preview.state.error)}</p>
              <Button className="mt-2" size="sm" onClick={() => void retryExit()}>
                {msg("重试退出")}
              </Button>
            </div>
          )}
          {!preview.state.error && (
            <>
              <Button className="mt-3" size="sm" onClick={() => void preview.reopen()}>
                {msg("重新打开预览")}
              </Button>
              {onBack && (
                <Button className="mt-3 ml-2" size="sm" variant="ghost" onClick={onBack}>
                  {msg("返回审查")}
                </Button>
              )}
            </>
          )}
        </div>
      </section>
    );

  return (
    <section aria-label={msg("隔离页面预览")} className="flex h-full min-w-0 flex-col bg-panel">
      <header className="flex h-11 min-w-0 shrink-0 items-center gap-2 border-b border-line-1 px-4">
        {onBack && (
          <Button size="xs" variant="ghost" onClick={() => void leave(onBack)}>
            <IconArrowLeft size={13} /> {msg("返回审查")}
          </Button>
        )}
        <p
          className="min-w-0 flex-1 truncate text-[13px] font-medium text-text-1"
          title={session!.source.path}
        >
          {session!.source.title}
          {location ? <span className="text-text-3">{` · ${location}`}</span> : null}
        </p>
        <details className="relative shrink-0">
          <summary className="flex h-7 cursor-pointer list-none items-center rounded-md px-2 text-[12px] text-text-3 hover:bg-hover">
            {msg("详情")}
          </summary>
          <div className="absolute right-0 top-full z-20 mt-1 flex w-80 flex-col gap-2 rounded-lg border border-line-1 bg-panel p-3">
            <p className="min-w-0 truncate font-mono text-[10.5px] text-text-3">
              {msg("来源：{0}", session!.source.path)}
            </p>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span
                role="status"
                className="shrink-0 whitespace-nowrap rounded-md bg-tint-green px-2 py-1 text-[10.5px] text-text-2"
              >
                {pageReady ? msg("页面运行中") : msg("页面载入中")}
              </span>
              <span className="shrink-0 whitespace-nowrap rounded-md bg-block px-2 py-1 text-[10.5px] text-text-2">
                {msg("外部请求受限，管理权限已禁用")}
              </span>
            </div>
            <SourceBadges session={session!} />
          </div>
        </details>
        {onShowSource && (
          <Button
            size="xs"
            variant="ghost"
            leftSection={<IconCode size={13} />}
            onClick={() => void leave(onShowSource)}
          >
            {msg("查看源码")}
          </Button>
        )}
        <IconButton size="xs" label={msg("退出预览")} onClick={() => void preview.close()}>
          <IconPlayerStop size={13} />
        </IconButton>
      </header>
      {notice && (
        <div
          role="alert"
          className="flex min-w-0 shrink-0 items-center gap-2 bg-tint-yellow px-4 py-2 text-[11.5px] text-text-2"
        >
          <IconAlertTriangle size={14} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {notice.type === "external"
              ? msg("页面请求打开外部链接：{0}", notice.url)
              : notice.type === "resource_error"
                ? msg("页面资源失效：{0}", notice.message)
                : msg("页面运行错误：{0}", notice.message)}
          </span>
          {notice.type === "external" && safeExternal(notice.url) && (
            <a
              className="shrink-0 whitespace-nowrap text-purple"
              href={notice.url}
              target="_blank"
              rel="noreferrer"
            >
              <span className="inline-flex items-center gap-1">
                {msg("在外部打开")}
                <IconExternalLink size={12} />
              </span>
            </a>
          )}
          <Button size="xs" variant="ghost" onClick={() => setNotice(null)}>
            {msg("关闭")}
          </Button>
        </div>
      )}
      <iframe
        ref={frame}
        title={msg("{0} 的运行预览", session!.source.title)}
        src={session!.url}
        onLoad={loaded}
        sandbox="allow-scripts allow-forms"
        allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'"
        referrerPolicy="no-referrer"
        className="min-h-0 w-full flex-1 border-0 bg-panel"
      />
    </section>
  );
}
