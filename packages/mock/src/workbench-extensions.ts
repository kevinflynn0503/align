import type {
  AppChannelBinding,
  ChannelPin,
  ChannelPinInput,
  GlobalMemoryItem,
  ImportDshPluginResult,
  PersonalAppBridgeContext,
  PersonalAppBridgeRequest,
  PersonalAppBridgeResponse,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
  Task,
  TaskInput,
} from "@align/contracts";
import { STARTER_MEMORY_ID } from "@align/contracts";
import {
  ALIGN_PLUGIN_KERNEL_VERSION,
  hasAppPermission,
  isAlignSandboxAction,
} from "@align/plugin-kernel";

import { type Bus, type MockState, nextId, now } from "./state.js";

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

const APP_BASE_STYLE = `
  * { box-sizing: border-box; }
  body { margin: 0; font: 13px/1.5 -apple-system, "PingFang SC", "Segoe UI", sans-serif; }
  .app { padding: 20px; display: grid; gap: 16px; }
  .head h1 { margin: 0; font-size: 16px; font-weight: 600; }
  .head p { margin: 2px 0 0; color: var(--align-muted); font-size: 12.5px; }
  .card { border: 1px solid var(--align-border); border-radius: 12px; background: var(--align-bg); padding: 14px; }
  .label { font-size: 11.5px; font-weight: 600; letter-spacing: .04em; color: var(--align-muted); margin-bottom: 8px; }
  .row { display: flex; align-items: center; gap: 10px; min-height: 32px; }
  .pill { padding: 1px 8px; border-radius: 999px; font-size: 11.5px; background: var(--align-surface); color: var(--align-muted); white-space: nowrap; }
  .pill.run { background: rgb(65 130 245 / 14%); color: rgb(65 130 245); }
  .pill.wait { background: rgb(234 121 8 / 14%); color: rgb(234 121 8); }
  .pill.review { background: var(--align-accent-tint); color: var(--align-accent); }
  .pill.done { background: rgb(34 168 110 / 14%); color: rgb(34 168 110); }
  button { font: inherit; cursor: pointer; }
  .btn { height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--align-border); background: var(--align-bg); color: var(--align-fg); }
  .btn.primary { border-color: transparent; background: var(--align-accent); color: #fff; }
  .muted { color: var(--align-muted); }
`;

const AUTH_SANDBOX_SOURCE = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><style>${APP_BASE_STYLE}
  .seg { display: inline-flex; padding: 3px; border-radius: 10px; background: var(--align-surface); gap: 2px; }
  .seg button { height: 28px; padding: 0 12px; border: 0; border-radius: 8px; background: transparent; color: var(--align-muted); }
  .seg button[aria-pressed="true"] { background: var(--align-bg); color: var(--align-fg); box-shadow: 0 0 0 1px var(--align-border); }
  .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
  .metric b { display: block; font-size: 20px; font-weight: 600; }
  .metric span { font-size: 12px; color: var(--align-muted); }
  .log { font: 12px/1.7 ui-monospace, Menlo, monospace; color: var(--align-muted); }
  .log div::before { content: "› "; color: var(--align-accent); }
  .tasks .row + .row { border-top: 1px solid var(--align-border); }
  .tasks .title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style></head>
<body>
<div class="app">
  <div class="head"><h1 data-t="title"></h1><p data-t="subtitle"></p></div>
  <div class="row" style="justify-content: space-between;">
    <div class="seg" id="modes"></div>
    <button class="btn primary" id="snap" data-t="snap"></button>
  </div>
  <div class="card"><div class="metrics" id="metrics"></div></div>
  <div class="card"><div class="label" data-t="log"></div><div class="log" id="log"></div></div>
  <div class="card tasks"><div class="label" data-t="tasks"></div><div id="tasks"></div></div>
</div>
<script>
  const zh = document.documentElement.lang.startsWith("zh");
  const T = zh
    ? { title: "登录与验证码调测沙盒", subtitle: "模拟不同网络与存储条件下的登录流程", snap: "采集快照", log: "事件日志", tasks: "# 登录与账户 · 任务",
        modes: ["正常", "漫游兜底", "无痕降级"], metrics: ["登录成功率", "平均耗时", "验证码触发"], saved: "快照已保存",
        status: { running: "进行中", waiting: "等你处理", todo: "待派发", review: "待审查", done: "已完成" },
        logs: [["短信通道可用", "会话写入 cookie", "第 3 次失败后出现图形验证码"], ["短信超时，30 秒后转语音", "语音验证码已送达", "会话写入 cookie"], ["localStorage 不可用", "回退到内存会话", "首屏静默恢复会话"]] }
    : { title: "Sign-in & captcha sandbox", subtitle: "Simulate sign-in under different network and storage conditions", snap: "Capture snapshot", log: "Event log", tasks: "# Sign-in & accounts · Tasks",
        modes: ["Normal", "Roaming fallback", "Private mode"], metrics: ["Success rate", "Avg. time", "Captcha shown"], saved: "Snapshot saved",
        status: { running: "In progress", waiting: "Needs you", todo: "Unassigned", review: "In review", done: "Done" },
        logs: [["SMS channel available", "Session written to cookie", "Image captcha after 3rd failure"], ["SMS timed out, voice in 30 s", "Voice code delivered", "Session written to cookie"], ["localStorage unavailable", "Fell back to in-memory session", "Session restored silently"]] };
  const DATA = [["98.2%", "420ms", "3"], ["91.5%", "31.2s", "1"], ["97.8%", "460ms", "2"]];
  document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = T[el.dataset.t]));
  let mode = 0;
  const render = () => {
    document.getElementById("modes").innerHTML = T.modes.map((m, i) => '<button aria-pressed="' + (i === mode) + '" data-i="' + i + '">' + m + "</button>").join("");
    document.getElementById("metrics").innerHTML = T.metrics.map((m, i) => '<div class="metric"><b>' + DATA[mode][i] + "</b><span>" + m + "</span></div>").join("");
    document.getElementById("log").innerHTML = T.logs[mode].map((l) => "<div>" + l + "</div>").join("");
  };
  document.getElementById("modes").addEventListener("click", (e) => {
    const i = e.target.dataset && e.target.dataset.i;
    if (i !== undefined) { mode = Number(i); render(); }
  });
  document.getElementById("snap").addEventListener("click", () => {
    const line = document.createElement("div");
    line.textContent = T.saved + " · " + new Date().toTimeString().slice(0, 5);
    document.getElementById("log").appendChild(line);
  });
  render();
  const cls = { running: "run", waiting: "wait", review: "review", done: "done" };
  const showTasks = (rows) => {
    document.getElementById("tasks").innerHTML = rows.map((t) =>
      '<div class="row"><span class="title">' + t.title + '</span><span class="pill ' + (cls[t.status] || "") + '">' + (T.status[t.status] || t.status || "") + "</span></div>").join("");
  };
  (async () => {
    try {
      const rows = window.alignApp && window.alignApp.readWork ? await window.alignApp.readWork({ channelId: "auth" }) : [];
      showTasks(rows.length ? rows : []);
    } catch (err) { showTasks([]); }
  })();
</script>
</body>
</html>
`;

const RELEASE_SCHEDULE_SOURCE = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><style>${APP_BASE_STYLE}
  .milestones { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
  .ms b { display: block; font-weight: 600; }
  .ms .date { font-size: 12px; color: var(--align-muted); }
  .bar { height: 6px; border-radius: 6px; background: var(--align-surface); margin-top: 10px; overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: 6px; background: var(--align-accent); }
  .check { display: flex; align-items: center; gap: 10px; min-height: 34px; cursor: pointer; }
  .check + .check { border-top: 1px solid var(--align-border); }
  .check input { width: 16px; height: 16px; accent-color: var(--align-accent); }
  .check.done span { color: var(--align-muted); text-decoration: line-through; }
  .count { float: right; font-weight: 500; color: var(--align-fg); letter-spacing: 0; }
</style></head>
<body>
<div class="app">
  <div class="head"><h1 data-t="title"></h1><p data-t="subtitle"></p></div>
  <div class="milestones" id="ms"></div>
  <div class="card"><div class="label"><span data-t="check"></span><span class="count" id="count"></span></div><div id="list"></div></div>
</div>
<script>
  const zh = document.documentElement.lang.startsWith("zh");
  const T = zh
    ? { title: "跨项目发版排期台", subtitle: "v0.2 · 计划 12 月 20 日发布", check: "发版检查表", done: "完成",
        ms: [["功能冻结", "12-12", 100], ["回归测试", "12-16", 60], ["正式发布", "12-20", 0]],
        items: ["全部测试通过", "更新日志已写好", "macOS 安装包已签名", "Windows 安装包已生成", "官网下载链接已更新"] }
    : { title: "Cross-project release planner", subtitle: "v0.2 · planned for Dec 20", check: "Release checklist", done: "done",
        ms: [["Feature freeze", "12-12", 100], ["Regression testing", "12-16", 60], ["Release", "12-20", 0]],
        items: ["All tests pass", "Changelog written", "macOS build signed", "Windows installer built", "Website download links updated"] };
  document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = T[el.dataset.t]));
  document.getElementById("ms").innerHTML = T.ms.map((m) =>
    '<div class="card ms"><b>' + m[0] + '</b><span class="date">' + m[1] + '</span><div class="bar"><i style="width:' + m[2] + '%"></i></div></div>').join("");
  let state = [true, true, true, false, false];
  const render = () => {
    document.getElementById("list").innerHTML = T.items.map((it, i) =>
      '<label class="check' + (state[i] ? " done" : "") + '"><input type="checkbox" data-i="' + i + '"' + (state[i] ? " checked" : "") + "><span>" + it + "</span></label>").join("");
    document.getElementById("count").textContent = state.filter(Boolean).length + "/" + state.length + " " + T.done;
  };
  document.getElementById("list").addEventListener("change", (e) => {
    const i = Number(e.target.dataset.i);
    state[i] = e.target.checked;
    render();
    if (window.alignApp && window.alignApp.setStorage) window.alignApp.setStorage("checklist", state).catch(() => {});
  });
  (async () => {
    try {
      const saved = window.alignApp && window.alignApp.getStorage ? await window.alignApp.getStorage("checklist") : null;
      if (Array.isArray(saved) && saved.length === state.length) state = saved;
    } catch (err) {}
    render();
  })();
</script>
</body>
</html>
`;

export function seedWorkbenchExtensions(state: MockState): void {
  const pins: ChannelPin[] = [
    {
      id: "pin-auth-decision",
      channelId: "auth",
      kind: "doc",
      title: "登录与账户 · 决策",
      target: ".work/decisions/auth.md",
      createdAt: minutesAgo(360),
    },
    {
      id: "pin-auth-spec",
      channelId: "auth",
      kind: "doc",
      title: "29-target-design-spec.md",
      target: "docs/product/29-target-design-spec.md",
      createdAt: minutesAgo(320),
    },
    {
      id: "pin-auth-gateway",
      channelId: "auth",
      kind: "doc",
      title: "国际漫游短信网关监控",
      target: "docs/ops/sms-gateway.html",
      createdAt: minutesAgo(180),
    },
    {
      id: "pin-shell-decision",
      channelId: "shell",
      kind: "doc",
      title: "桌面外壳 · 决策",
      target: ".work/decisions/shell.md",
      createdAt: minutesAgo(240),
    },
    {
      id: "pin-perf-trace",
      channelId: "perf",
      kind: "doc",
      title: "冷启动性能报告",
      target: "docs/perf/report.html",
      createdAt: minutesAgo(120),
    },
  ];
  for (const pin of pins) state.channelPins.set(pin.id, pin);

  const authApp: PersonalAppView = {
    manifest: {
      id: "app-auth-sandbox",
      title: "登录与验证码调测沙盒",
      subtitle: "个人调测应用：多状态登录限流、图形验证码与漫游兜底模拟器",
      version: "1.0.0",
      entry: "workbench://apps/auth-sandbox",
      slots: ["sidebar-personal-app", "channel-pinned-tab", "global-page"],
      permissions: ["read-work", "write-work", "storage"],
      tools: [
        {
          name: "simulate_login_state",
          description: "切换登录沙盒的限流或漫游兜底状态并采集验证快照。",
        },
      ],
    },
    enabled: true,
    entryUrl: "workbench://apps/auth-sandbox",
    pinnedChannelIds: ["auth"],
    sourceCode: AUTH_SANDBOX_SOURCE,
    updatedAt: minutesAgo(90),
  };

  const scheduleApp: PersonalAppView = {
    manifest: {
      id: "app-release-schedule",
      title: "跨项目发版排期台",
      subtitle: "个人效率面板：跨项目里程碑排期与桌面端发版核查表",
      version: "1.0.0",
      entry: "workbench://apps/release-schedule",
      slots: ["sidebar-personal-app", "channel-pinned-tab", "global-page"],
      permissions: ["read-work", "storage"],
    },
    enabled: true,
    entryUrl: "workbench://apps/release-schedule",
    pinnedChannelIds: ["shell"],
    sourceCode: RELEASE_SCHEDULE_SOURCE,
    updatedAt: minutesAgo(150),
  };

  state.personalApps.set(authApp.manifest.id, authApp);
  state.personalApps.set(scheduleApp.manifest.id, scheduleApp);
  state.appChannelBindings.set(authApp.manifest.id, new Map([["align", ["auth"]]]));
  state.appChannelBindings.set(scheduleApp.manifest.id, new Map([["align", ["shell"]]]));

  const memories: GlobalMemoryItem[] = [
    {
      id: "mem-auth-mask",
      title: "防账户枚举掩码一致性规则",
      body: "所有登录、找回密码与验证码接口对已注册与未注册账号必须返回完全一致的掩码格式与耗时分布，严禁在错误码或响应体中暴露账号存在性。\n\n同时对高频手机号与 IP 做桶限流，避免被撞库扫描。",
      projectId: "align",
      channelTag: "auth",
      updatedAt: minutesAgo(260),
    },
    {
      id: "mem-storage-fallback",
      title: "无痕模式存储安全降级",
      body: "客户端及 Web 登录态禁止硬依赖 localStorage，遇到 Safari 无痕或沙盒受限时自动回退内存态存储，并在首屏静默恢复会话。",
      projectId: "align",
      channelTag: "auth",
      updatedAt: minutesAgo(200),
    },
    {
      id: "mem-shell-window",
      title: "桌面窗口状态持久化边界",
      body: "Electron 主进程在 ready-to-show 之前就读取上次的窗口坐标与侧栏折叠状态，严禁把 window bounds 写回项目仓库 `.work/`，只落盘在 `~/.align/` 用户状态目录。\n\n多显示器拔插后若坐标越出当前可见工作区，自动回退到主屏居中。",
      projectId: "align",
      channelTag: "shell",
      updatedAt: minutesAgo(150),
    },
    {
      id: "mem-perf-chunk",
      title: "重型可视化依赖必须按需懒加载",
      body: "Excalidraw、Mermaid 与 Cytoscape 等兆字节级依赖严禁打入主入口 chunk，一律通过 React.lazy 在打开对应文档或节点图谱时加载。",
      projectId: "align",
      channelTag: "perf",
      updatedAt: minutesAgo(110),
    },
    {
      id: "mem-ui-zero-shadow",
      title: "界面六条视觉硬约束",
      body: "全局严禁使用阴影、悬停位移缩放或 ring 冒充边框；所有卡片统一使用 1px border-line-1 与语义浅色底，深浅双主题共享同一套 CSS 变量令牌。",
      projectId: "align",
      channelTag: "shell",
      updatedAt: minutesAgo(85),
    },
    {
      id: "mem-adversarial-review",
      title: "异源模型交叉审查原则",
      body: "关键模块分支在合入主干前优先调度非编写方 CLI 在独立只读上下文执行对抗审查，重点核查权限边界、并发竞态与失败回滚路径。",
      updatedAt: minutesAgo(40),
    },
  ];
  for (const mem of memories) state.globalMemories.set(mem.id, mem);
}

export function listChannelPins(state: MockState, channelId?: string): readonly ChannelPin[] {
  const all = [...state.channelPins.values()];
  return channelId ? all.filter((pin) => pin.channelId === channelId) : all;
}

export function saveChannelPin(state: MockState, bus: Bus, input: ChannelPinInput): ChannelPin {
  const channelId = input.channelId.trim();
  const title = input.title.trim();
  const target = input.target.trim();
  if (!channelId) throw new Error("Channel id is required");
  if (!title) throw new Error("Pin title is required");
  if (!target) throw new Error("Pin target is required");

  const duplicate = !input.id
    ? [...state.channelPins.values()].find(
        (pin) => pin.channelId === channelId && pin.kind === input.kind && pin.target === target,
      )
    : undefined;
  const id = input.id ?? duplicate?.id ?? nextId("pin");
  const previous = state.channelPins.get(id);
  const subtitle = input.subtitle?.trim();
  const saved: ChannelPin = {
    id,
    channelId,
    kind: input.kind,
    title,
    target,
    ...(subtitle ? { subtitle } : {}),
    createdAt: previous?.createdAt ?? now(),
  };
  state.channelPins.set(id, saved);
  bus.emit("channelPins", [id]);
  return saved;
}

export function removeChannelPin(state: MockState, bus: Bus, pinId: string): void {
  state.channelPins.delete(pinId);
  bus.emit("channelPins", [pinId]);
}

function resolveAppChannels(
  state: MockState,
  appId: string,
  projectId?: string,
): readonly string[] {
  const perProject = state.appChannelBindings.get(appId);
  if (!perProject) return [];
  if (projectId) return [...(perProject.get(projectId) ?? [])];
  const activeProjectId = state.project?.id;
  if (activeProjectId && perProject.has(activeProjectId)) {
    return [...(perProject.get(activeProjectId) ?? [])];
  }
  return [...new Set([...perProject.values()].flat())];
}

export function listPersonalApps(state: MockState, projectId?: string): readonly PersonalAppView[] {
  return [...state.personalApps.values()].map((app) => ({
    ...structuredClone(app),
    pinnedChannelIds: [...resolveAppChannels(state, app.manifest.id, projectId)],
  }));
}

export function savePersonalApp(
  state: MockState,
  bus: Bus,
  input: SavePersonalAppInput,
): PersonalAppView {
  const title = input.title.trim();
  if (!title) throw new Error("App title is required");
  const id = input.id?.trim() || nextId("app");
  const existing = state.personalApps.get(id);
  const subtitle =
    input.subtitle !== undefined ? input.subtitle.trim() : existing?.manifest.subtitle;
  const entryUrl = input.entryUrl?.trim() || existing?.entryUrl || `workbench://apps/${id}`;
  const slots = input.slots
    ? [...input.slots]
    : (existing?.manifest.slots ?? ["sidebar-personal-app", "channel-pinned-tab", "global-page"]);
  const permissions = input.permissions
    ? [...input.permissions]
    : (existing?.manifest.permissions ?? ["read-work", "storage"]);
  const tools = input.tools
    ? structuredClone([...input.tools])
    : existing?.manifest.tools
      ? structuredClone([...existing.manifest.tools])
      : undefined;
  const sourceCode = input.sourceCode !== undefined ? input.sourceCode : existing?.sourceCode;

  const saved: PersonalAppView = {
    manifest: {
      id,
      title,
      ...(subtitle ? { subtitle } : {}),
      version: existing?.manifest.version ?? "1.0.0",
      entry: entryUrl,
      slots,
      permissions,
      ...(tools ? { tools } : {}),
    },
    enabled: input.enabled ?? existing?.enabled ?? true,
    entryUrl,
    pinnedChannelIds: [...resolveAppChannels(state, id)],
    ...(sourceCode !== undefined ? { sourceCode } : {}),
    updatedAt: now(),
  };
  state.personalApps.set(id, saved);
  bus.emit("personalApps", [id]);
  return structuredClone(saved);
}

export function importDshPlugin(
  state: MockState,
  bus: Bus,
  sourceDir: string,
): ImportDshPluginResult {
  const trimmed = sourceDir.trim();
  if (!trimmed) throw new Error("DSH plugin directory path is required");
  const slug = trimmed.split(/[\\/]/u).filter(Boolean).pop() ?? "dsh-plugin";
  const id = slug.toLowerCase().replace(/[^a-z0-9-]+/gu, "-") || nextId("dsh");
  const app = savePersonalApp(state, bus, {
    id,
    title: slug,
    subtitle: `Imported from ${trimmed}`,
    sourceCode: `<div style="padding:16px;font-family:var(--font-sans,sans-serif)"><h3>${slug}</h3><p style="opacity:0.7">DSH plugin (${trimmed})</p></div>`,
    slots: ["channel-pinned-tab", "sidebar-personal-app"],
    permissions: ["storage", "read-work"],
  });
  return { app, sourceDir: trimmed, warnings: [] };
}

export function removePersonalApp(state: MockState, bus: Bus, appId: string): void {
  state.personalApps.delete(appId);
  state.appChannelBindings.delete(appId);
  bus.emit("personalApps", [appId]);
}

export function setPersonalAppChannels(
  state: MockState,
  bus: Bus,
  appId: string,
  projectId: string,
  channelIds: readonly string[],
): AppChannelBinding {
  const app = state.personalApps.get(appId);
  if (!app) throw new Error(`Unknown personal app: ${appId}`);
  const normalized = [...new Set(channelIds.map((id) => id.trim()).filter(Boolean))];
  let perProject = state.appChannelBindings.get(appId);
  if (!perProject) {
    perProject = new Map();
    state.appChannelBindings.set(appId, perProject);
  }
  perProject.set(projectId, normalized);
  const updatedAt = now();
  state.personalApps.set(appId, {
    ...app,
    pinnedChannelIds: [...resolveAppChannels(state, appId)],
    updatedAt,
  });
  bus.emit("personalApps", [appId]);
  return {
    appId,
    projectId,
    channelIds: normalized,
    updatedAt,
  };
}

/**
 * The mock's answer to one `window.alignApp` call, with the same permission
 * gate as the real Host. Storage lives in memory for the session; the mock
 * makes no network calls, so `fetch` is refused rather than faked.
 */
export async function personalAppRequest(
  state: MockState,
  appId: string,
  request: PersonalAppBridgeRequest,
  context: PersonalAppBridgeContext | undefined,
  createTask: (input: TaskInput) => Promise<Task>,
): Promise<PersonalAppBridgeResponse> {
  const requestId = request.requestId || "req-0";
  const answer = (result: unknown): PersonalAppBridgeResponse => ({
    type: "align-app:response",
    requestId,
    appId,
    ok: true,
    result,
  });
  const refuse = (code: string, message: string): PersonalAppBridgeResponse => ({
    type: "align-app:response",
    requestId,
    appId,
    ok: false,
    error: { code, message },
  });
  const app = state.personalApps.get(appId);
  if (!app) return refuse("APP_NOT_FOUND", `Personal App "${appId}" does not exist`);
  if (!isAlignSandboxAction(request.action))
    return refuse("INVALID_REQUEST", `Unsupported sandbox action: ${request.action}`);
  const gate = hasAppPermission(app.manifest.permissions, request.action);
  if (!gate.allowed)
    return {
      ...refuse("PERMISSION_DENIED", `Personal App "${appId}" lacks "${gate.required}"`),
      error: {
        code: "PERMISSION_DENIED",
        message: `Personal App "${appId}" lacks "${gate.required}"`,
        requiredPermission: gate.required,
      },
    };
  const body = request.payload ?? {};
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  let store = state.appStorage.get(appId);
  if (!store) state.appStorage.set(appId, (store = new Map()));
  switch (request.action) {
    case "getContext":
      return answer({
        appId,
        title: app.manifest.title,
        permissions: app.manifest.permissions,
        pinnedChannelIds: resolveAppChannels(state, appId),
      });
    case "getStorage":
      return text(body.key)
        ? answer(store.get(text(body.key)) ?? null)
        : refuse("INVALID_REQUEST", "getStorage requires a non-empty key");
    case "setStorage":
      if (!text(body.key)) return refuse("INVALID_REQUEST", "setStorage requires a non-empty key");
      store.set(text(body.key), body.value ?? null);
      return answer({ ok: true });
    case "readWork": {
      const channelId = text(body.channelId) || context?.channelId;
      const scope = new Set(channelId ? [channelId] : []);
      for (let grew = Boolean(channelId); grew;) {
        grew = false;
        for (const area of state.areas.values())
          if (area.parentId && scope.has(area.parentId) && !scope.has(area.id)) {
            scope.add(area.id);
            grew = true;
          }
      }
      return answer(
        [...state.tasks.values()]
          .filter(
            (t) =>
              (!channelId || scope.has(t.areaId)) &&
              (!text(body.status) || t.status === text(body.status)),
          )
          .map((t) => ({ id: t.id, title: t.title, status: t.status, channelId: t.areaId })),
      );
    }
    case "createTask": {
      const title = text(body.title);
      const channelId = text(body.channelId) || context?.channelId;
      if (!title) return refuse("INVALID_REQUEST", "createTask requires a non-empty string title");
      if (!channelId || !state.areas.has(channelId))
        return refuse("HANDLER_ERROR", `Unknown channel: ${channelId ?? ""}`);
      const task = await createTask({ title, areaId: channelId });
      return answer({ ok: true, title, taskId: task.id });
    }
    case "fetch":
      return refuse("HANDLER_ERROR", "Network requests are not available in this environment");
  }
}

export function pluginApiCatalog(): PluginRuntimeApiCatalog {
  return {
    version: ALIGN_PLUGIN_KERNEL_VERSION,
    slots: ["sidebar-personal-app", "channel-pinned-tab", "channel-inspector", "global-page"],
    hostMethods: [
      "tasks",
      "areas",
      "createTask",
      "updateTask",
      "channelPins",
      "saveChannelPin",
      "globalMemories",
    ],
    guestGlobal: "window.alignApp",
    typesDts: [
      "export interface AlignAppBridge {",
      "  readonly version: string;",
      "  listTasks(channelId?: string): Promise<readonly { id: string; title: string; status: string }[]>;",
      "  createTask(input: { title: string; channelId: string; acceptance?: string }): Promise<{ id: string }>;",
      "  getStorage(key: string): Promise<string | null>;",
      "  setStorage(key: string, value: string): Promise<void>;",
      "}",
      "declare global {",
      "  interface Window {",
      "    readonly alignApp: AlignAppBridge;",
      "  }",
      "}",
    ].join("\n"),
  };
}

export function listGlobalMemories(
  state: MockState,
  projectId?: string,
): readonly GlobalMemoryItem[] {
  const all = [...state.globalMemories.values()];
  if (!projectId) return all;
  return all.filter((item) => !item.projectId || item.projectId === projectId);
}

export function saveGlobalMemory(
  state: MockState,
  bus: Bus,
  input: SaveGlobalMemoryInput,
): GlobalMemoryItem {
  const title = input.title.trim();
  if (!title) throw new Error("Memory title is required");
  const id = input.id?.trim() || nextId("mem");
  const channelTag = input.channelTag?.trim();
  const projectId = input.projectId?.trim();
  const saved: GlobalMemoryItem = {
    id,
    title,
    body: input.body,
    ...(channelTag ? { channelTag } : {}),
    ...(projectId ? { projectId } : {}),
    updatedAt: now(),
  };
  state.globalMemories.set(id, saved);
  bus.emit("memories", [id]);
  return saved;
}

/** The example card of a first visit; the visit is remembered whether or not the card is kept. */
export function seedStarterMemory(
  state: MockState,
  bus: Bus,
  card: { readonly title: string; readonly body: string },
): GlobalMemoryItem | null {
  if (state.starterMemorySeeded) return null;
  state.starterMemorySeeded = true;
  if (state.globalMemories.size > 0) return null;
  return saveGlobalMemory(state, bus, { id: STARTER_MEMORY_ID, ...card });
}

export function removeGlobalMemory(state: MockState, bus: Bus, memoryId: string): void {
  state.globalMemories.delete(memoryId);
  bus.emit("memories", [memoryId]);
}
