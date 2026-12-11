import { SEED_DOCUMENTS } from "./seed-docs/index.js";
import type { MockState } from "./state.js";

/*
 * English for the demo project, used when a MockHost is created with
 * `locale: "en"` (the product site's English page). The seed itself stays
 * Chinese; this table replaces whole display strings after seeding. Values that
 * act as logic rather than text — priority levels, the 共同理解 section names
 * parsed out of Markdown headings, file paths — are deliberately absent, and
 * Map keys are never touched, so lookups keep working.
 */
const EN: Readonly<Record<string, string>> = {
  "账户中心与桌面客户端：登录、验证码、桌面外壳与性能。":
    "Account center and desktop client: sign-in, captcha, desktop shell and performance.",
  登录与账户: "Sign-in & accounts",
  "注册、登录、会话、密码与二次验证。": "Sign-up, sign-in, sessions, passwords and 2FA.",
  验证码: "Captcha",
  "图形与短信验证码；限流规则见 decisions。":
    "Image and SMS captcha; rate limits are in decisions.",
  桌面外壳: "Desktop shell",
  "窗口、侧栏、顶栏、主题与窗口状态持久化。":
    "Window, sidebar, top bar, theme and window-state persistence.",
  性能: "Performance",
  "启动时间与大列表渲染。": "Startup time and large-list rendering.",
  "你负责登录与账户这个节点。改动前先读节点的 README 与 decisions。":
    "You own Sign-in & accounts. Read the node's README and decisions before changing anything.",
  "你负责桌面外壳。只改 apps/desktop 与 packages/ui/src/shell。":
    "You own the desktop shell. Only change apps/desktop and packages/ui/src/shell.",
  "通用 Worker。": "General worker.",
  加图形验证码: "Add image captcha",
  "登录页错误 3 次后出现图形验证码；单元测试覆盖生成与校验。":
    "Show an image captcha after 3 failed sign-ins; unit tests cover generation and checking.",
  加短信验证码: "Add SMS captcha",
  "支持国内号码；60 秒限流；测试覆盖限流。":
    "Domestic numbers; 60-second rate limit; tests cover the limit.",
  改密码流程超时: "Password reset timeout",
  "重置链接 15 分钟过期；过期后提示重新发送。":
    "Reset links expire after 15 minutes, then prompt to resend.",
  侧栏折叠状态持久化: "Persist sidebar collapse",
  "重启后侧栏保持上次折叠状态。": "The sidebar keeps its collapsed state after a restart.",
  深色主题启动闪白: "White flash on dark launch",
  "深色模式下冷启动首帧不出现白色。": "No white first frame on a cold start in dark mode.",
  记住窗口位置与大小: "Remember window position and size",
  "冷启动时间降到 1.5s 内": "Cold start under 1.5 s",
  "M1 上 5 次冷启动平均 ≤ 1.5s。": "Average of 5 cold starts on M1 ≤ 1.5 s.",
  用户反馈: "User feedback",
  "群里两位试用的朋友，已匿名。": "Two trial users from the group chat, anonymized.",
  "任务卡上看不出是谁在做，得点进去才知道。卡片上放个头像吧。":
    "You can't tell who is on a task card without opening it. Put an avatar on the card.",
  反馈工具栏透出滚动卡片: "Feedback toolbar shows cards scrolling behind it",
  "反馈页滚动的时候，顶部的筛选条会透出下面的卡片，看着像坏了。":
    "When the feedback page scrolls, cards show through the filter bar. It looks broken.",
  "反馈那一页往下滚，标题和筛选之间会露出后面的卡片，深色主题下更明显。":
    "Scrolling the feedback page reveals cards between the title and filters, worse in dark mode.",
  "我这边也是，浅色也能看到一条一条的。": "Same here, I can see stripes in light mode too.",
  "顶部标题与筛选应是一块不透明的连续表面，滚动时不透出卡片。":
    "The title and filters should be one opaque surface that cards never show through.",
  "核对深浅两套主题下的表现。": "Check both light and dark themes.",
  任务卡要带负责人头像: "Show the owner's avatar on task cards",
  "看板卡底部显示「头像 名字 · 状态」。": "Board cards show 'avatar name · status' at the bottom.",
  工作树想按模块折叠: "Collapse the work tree by module",
  "工作树一长就找不到东西了，能不能按模块折叠，只看我这周在跟的那几条。":
    "A long work tree is hard to scan. Let me collapse by module and see only what I follow this week.",
  "树行的折叠只影响自己的子项；父级显示子项进度环。":
    "Collapsing a row affects only its children; parents show a progress ring.",
  "「我这周在跟的」是否指负责人是自己的记录？":
    "Does 'what I follow this week' mean records I own?",
  跑了多久要能一眼看见: "Show run time at a glance",
  "Agent 跑着的时候我想知道它跑了多久、改了几个文件，现在得翻日志。":
    "While an agent runs I want to see how long and how many files changed, without reading logs.",
  "任务详情的「执行」行显示运行状态、时长与改动数。":
    "The task's Run row shows status, duration and change count.",
  上下文就近: "Context stays close",
  登录失败: "Failed sign-in",
  "登录失败 3 次后出现图形验证码": "Image captcha after 3 failed sign-ins",
  支持短信验证码登录: "Sign in with SMS code",
  "重启后窗口回到上次的位置与尺寸；多显示器下不越界。":
    "After a restart the window returns to its last position and size, within screen bounds.",
  "支持第三方 OAuth 登录（微信 / GitHub）": "Third-party OAuth sign-in (WeChat / GitHub)",
  "首期只做微信与 GitHub；账号绑定走已有会话；不含企业 SSO。":
    "WeChat and GitHub first; account linking uses the existing session; no enterprise SSO.",
  深色主题冷启动首帧闪白: "Dark theme flashes white on cold start",
  "macOS 深色模式下冷启动第一帧为白色，约 200ms。":
    "On macOS in dark mode the first frame is white for about 200 ms.",
  密码重置链接过期后仍可打开: "Expired reset links still open",
  "15 分钟后点击重置链接仍进入改密码页；应提示重新发送。":
    "A reset link still opens the reset page after 15 minutes; it should prompt to resend.",
  "M1 冷启动耗时超过 3 秒": "Cold start on M1 takes over 3 s",
  "5 次冷启动平均 3.4s；Activity Monitor 显示主进程阻塞在读取 window-state。":
    "5 cold starts average 3.4 s; Activity Monitor shows the main process blocked reading window-state.",
  "密码重置链接 15 分钟过期": "Reset links expire after 15 minutes",
  "登录失败计数按 IP+账号联合键": "Count failed sign-ins by IP + account",
  "过期测试的 RESET_LINK_TTL 从哪里读？": "Where should the expiry test read RESET_LINK_TTL from?",
  "过期测试需要 RESET_LINK_TTL=900。写进本地 .env，还是直接用代码里的常量？":
    "The expiry test needs RESET_LINK_TTL=900. Put it in the local .env, or use the constant in code?",
  "写进本地 .env": "Local .env",
  用代码里的常量: "The constant in code",
  "开始处理「改密码流程超时」。先读节点上下文。":
    "Starting 'Password reset timeout'. Reading the node context first.",
  "decisions 已写明 15 分钟过期，按此实现。":
    "decisions specifies a 15-minute expiry; implementing that.",
  "开始处理「侧栏折叠状态持久化」。": "Starting 'Persist sidebar collapse'.",
  "已完成「记住窗口位置与大小」。": "Finished 'Remember window position and size'.",
  "已完成「侧栏折叠状态持久化」：2 个文件改动，typecheck 与 test 通过。":
    "Finished 'Persist sidebar collapse': 2 files changed, typecheck and tests pass.",
  "登录与账户 · 决策": "Sign-in & accounts · Decisions",
  国际漫游短信网关监控: "Roaming SMS gateway monitor",
  "NTT Docomo / SoftBank 实时回执延迟、失败码分布与语音兜底监控。":
    "Live delivery latency, failure codes and voice fallback for NTT Docomo / SoftBank.",
  "桌面外壳 · 决策": "Desktop shell · Decisions",
  冷启动性能报告: "Cold-start performance report",
  "M1 机型冷启动 IPC 握手与首帧渲染耗时分布。":
    "IPC handshake and first-frame timings on M1 cold starts.",
  登录与验证码调测沙盒: "Sign-in & captcha sandbox",
  "个人调测应用：多状态登录限流、图形验证码与漫游兜底模拟器":
    "Personal test app: sign-in rate limits, image captcha and roaming fallback simulator",
  "切换登录沙盒的限流或漫游兜底状态并采集验证快照。":
    "Switch the sandbox's rate-limit or roaming state and capture a snapshot.",
  跨项目发版排期台: "Cross-project release planner",
  "个人效率面板：跨项目里程碑排期与桌面端发版核查表":
    "Personal planner: cross-project milestones and a desktop release checklist",
  防账户枚举掩码一致性规则: "Consistent masking against account enumeration",
  无痕模式存储安全降级: "Safe storage fallback in private mode",
  桌面窗口状态持久化边界: "Where desktop window state is stored",
  重型可视化依赖必须按需懒加载: "Lazy-load heavy visualization libraries",
  界面六条视觉硬约束: "Six hard visual rules",
  异源模型交叉审查原则: "Cross-model review",
  "图形验证码统一走 svg-captcha，在连续登录失败 3 次后触发；限流规则以决策文档为准。":
    "Image captcha uses svg-captcha after 3 failed sign-ins; the decision doc governs rate limits.",
  "侧栏折叠状态并入 userData/window-state.json，由主进程在窗口首帧前同步读取。":
    "Sidebar collapse joins userData/window-state.json, read by the main process before the first frame.",
  "侧栏折叠状态持久化已完成并提交审查（typecheck/test 全绿），深色主题防闪白可复用同一窗口初始化入口。":
    "Sidebar persistence is done and in review (typecheck/tests green); the dark-launch fix can reuse the same window init.",
  "密码重置链接 15 分钟过期校验已就绪，待人工批准写 .env 后即可跑通过期测试交审。":
    "The 15-minute reset expiry is ready; once .env access is approved the expiry test can run and go to review.",
  "已完成图形验证码生成与会话绑定骨架，正在补齐连续失败 3 次触发阈值与单测。":
    "Captcha generation and session binding are in place; adding the 3-failure threshold and unit tests.",
  "已明确本轮桌面外壳聚焦持久化与深色模式冷启动防闪白，不调整主交互布局。":
    "This round of desktop-shell work covers persistence and the dark-launch flash, not the main layout.",
  "登录页连续错误 3 次后要求图形验证码；单元测试覆盖生成与校验。":
    "Require an image captcha after 3 failed sign-ins; unit tests cover generation and checking.",
  "和短信验证码的 60 秒限流一起写进验收条件，避免两处口径不一致。":
    "Put this in the acceptance criteria with the 60-second SMS limit so both stay consistent.",
  "NAT 出口共用 IP 时会误伤同一公司的用户，建议加上设备指纹再判定。":
    "A shared NAT IP would block a whole company; add a device fingerprint before deciding.",
  "沿用了 t-window-bounds 的 window-state 文件；入口在 apps/desktop/src/main/index.ts。":
    "Reused the window-state file from t-window-bounds; the entry is apps/desktop/src/main/index.ts.",
  持续维护: "Ongoing",
  暂停: "Paused",
  已归档: "Archived",
  待明确: "Needs detail",
  可开始: "Ready",
  进行中: "In progress",
  有阻塞: "Blocked",
  待审阅或验收: "In review",
  已完成: "Done",
  已取消: "Canceled",
  项目: "Project",
  模块: "Module",
  需求: "Feature",
  缺陷: "Bug",
  待排查: "To triage",
  待修复: "To fix",
  修复中: "Fixing",
  待验证: "To verify",
  已关闭: "Closed",
  设计: "Design",
  调研与实验: "Research",
  执行任务: "Task",
  待派发: "Unassigned",
  等你处理: "Needs you",
  待审查: "In review",
  小周: "Zoe",
  阿禾: "Ho",
  小林: "Lin",
  "QA · 王": "QA · Wang",
  "# 决策\n": "# Decisions\n",
  "# 性能\n\n启动时间与大列表渲染。\n": "# Performance\n\nStartup time and large-list rendering.\n",
  "# 认证\n\n登录、注册、改密码。": "# Authentication\n\nSign-in, sign-up, password changes.",
  "- 重置链接 15 分钟过期\n- 单次使用": "- Reset links expire after 15 minutes\n- Single use",
  "# 桌面外壳\n\n窗口状态存在 userData/window-state.json。":
    "# Desktop shell\n\nWindow state lives in userData/window-state.json.",
  标题: "Title",
  状态: "Status",
  所属: "Parent",
  负责人: "Owner",
  描述: "Description",
  任务: "Tasks",
  来源: "Source",
  销售: "Sales",
  产品: "Product",
  内部: "Internal",
  优先级: "Priority",
  高: "High",
  中: "Medium",
  低: "Low",
  严重度: "Severity",
  报告人: "Reporter",
  "所有登录、找回密码与验证码接口对已注册与未注册账号必须返回完全一致的掩码格式与耗时分布，严禁在错误码或响应体中暴露账号存在性。\n\n同时对高频手机号与 IP 做桶限流，避免被撞库扫描。":
    "Sign-in, password recovery and captcha endpoints must return identical masking and timing for registered and unregistered accounts, and never reveal whether an account exists.\n\nRate-limit frequent phone numbers and IPs to block credential stuffing.",
  "客户端及 Web 登录态禁止硬依赖 localStorage，遇到 Safari 无痕或沙盒受限时自动回退内存态存储，并在首屏静默恢复会话。":
    "Sign-in state must not depend on localStorage; in Safari private mode or a restricted sandbox, fall back to memory and restore the session silently.",
  "Electron 主进程在 ready-to-show 之前就读取上次的窗口坐标与侧栏折叠状态，严禁把 window bounds 写回项目仓库 `.work/`，只落盘在 `~/.align/` 用户状态目录。\n\n多显示器拔插后若坐标越出当前可见工作区，自动回退到主屏居中。":
    "The Electron main process reads the last window bounds and sidebar state before ready-to-show. Never write window bounds to `.work/`; keep them in `~/.align/`.\n\nIf a display is unplugged and the window lands off-screen, center it on the main display.",
  "Excalidraw、Mermaid 与 Cytoscape 等兆字节级依赖严禁打入主入口 chunk，一律通过 React.lazy 在打开对应文档或节点图谱时加载。":
    "Megabyte-sized libraries such as Excalidraw, Mermaid and Cytoscape stay out of the entry chunk and load with React.lazy when needed.",
  "全局严禁使用阴影、悬停位移缩放或 ring 冒充边框；所有卡片统一使用 1px border-line-1 与语义浅色底，深浅双主题共享同一套 CSS 变量令牌。":
    "No shadows, hover shifts or rings used as borders; cards use a 1px border-line-1 and a tinted background, with one token set for both themes.",
  "关键模块分支在合入主干前优先调度非编写方 CLI 在独立只读上下文执行对抗审查，重点核查权限边界、并发竞态与失败回滚路径。":
    "Before a critical branch merges, have a CLI other than the author review it read-only, focusing on permissions, races and rollback.",
  "README 约定窗口状态存 userData/window-state.json，所以折叠状态也放进同一个文件，而不是另开一份。首帧由主进程决定，因此读取必须在创建窗口之前同步完成；这里沿用现有的 restore() 读法，只加一个字段和默认值，避免迁移旧文件。":
    "The README keeps window state in userData/window-state.json, so the collapse flag goes in the same file. The main process decides the first frame, so it is read synchronously before the window is created, reusing restore() with one new field and a default.",
};

/** Phrases inside the seeded personal apps' HTML, replaced as substrings. */
const HTML_EN: readonly (readonly [string, string])[] = [
  ['lang="zh-CN"', 'lang="en"'],
  [
    "跨项目双周发版里程碑与桌面端灰度核查清单",
    "Biweekly milestones and the desktop rollout checklist",
  ],
  ["跨项目双周发版排期台", "Cross-project release planner"],
  [
    "支持正常态 / 30s 国际漫游语音兜底态 / 无痕内存降级态",
    "Normal · roaming voice fallback · private-mode fallback",
  ],
  ["登录与验证码调测沙盒", "Sign-in & captcha sandbox"],
  ["当前频道暂无关联任务", "No tasks in this channel yet"],
];

/** English versions of the seeded Markdown documents, by path. */
const FILES_EN: Readonly<Record<string, string>> = {
  "README.md": "# Align\n\nAccount centre: sign-in, SMS captcha, desktop shell and performance.\n",
  ...Object.fromEntries(SEED_DOCUMENTS.map((d) => [d.path, d.content.en])),
  ".work/notes/captcha.md":
    "# Captcha notes\n\n- SMS goes through Aliyun first, with room to switch providers.\n- Cache captcha images for 5 minutes to avoid regenerating them.\n",
  ".work/decisions/shell.md":
    "# Decisions\n\n## 2026-09-02 · Window state stays on this machine\nWhy: window bounds and sidebar state differ per machine and must not be written to `.work/`.\n\n## 2026-08-28 · The main process picks the dark first frame\nWhy: the background color is set before the renderer loads, so launch never flashes white.\n",
  ".work/notes/shell.md":
    "# Desktop shell notes\n\n- If a display is unplugged and the window is off-screen, center it on the main display.\n- Sidebar collapse and window size share one file.\n",
  ".work/modules/perf.md":
    "# Performance\n\nStartup time and large-list rendering.\n\n## Goals\n- Average cold start on M1 at or under 1.5 s;\n- A 1,000-row work tree scrolls at 60 fps.\n\n## Boundaries\nNo network optimization; heavy visualization libraries load on demand.\n",
  ".work/decisions/perf.md":
    "# Decisions\n\n## 2026-09-04 · Load Mermaid and Excalidraw on demand\nWhy: together they exceed 2 MB and would slow cold start in the entry bundle.\n",
  ".work/notes/perf.md":
    "# Performance notes\n\n- Cold-start samples use the average of 5 runs, excluding the first.\n- Reading window-state synchronously costs about 400 ms in the main process.\n",
  ".work/modules/auth.md":
    "# Sign-in & accounts\n\n## Goal\nSign-up, sign-in, sessions, password reset, 2FA.\n\n## Boundaries\nNo profile page; no third-party OAuth (separate node).\n\n## API conventions\n- Every auth endpoint returns `{ ok, code, message }`;\n- The session cookie is always `ca_session`.\n",
  ".work/decisions/auth.md":
    "# Decisions\n\n## 2026-08-20 · Reset links expire after 15 minutes\nWhy: security audit; matches SMS codes.\n\n## 2026-08-12 · Sessions use cookies, not localStorage\nWhy: smaller XSS surface; SSR-friendly.\n",
  ".work/notes/auth.md":
    "# Sign-in notes\n\n- Rate limiting uses Redis, with an in-memory fallback locally (tests).\n- Count failed sign-ins by IP + account.\n",
  ".work/modules/captcha.md":
    "# Captcha\n\nImage captcha uses svg-captcha; SMS goes through a provider layer.\n",
  ".work/decisions/captcha.md":
    "# Decisions\n\n## 2026-08-25 · Image captcha after the 3rd failure\nWhy: balances usability and brute-force protection.\n",
  ".work/modules/shell.md":
    "# Desktop shell\n\nElectron main and renderer shell: window, sidebar, top bar, theme.\n\n## Conventions\n- Window state lives in `userData/window-state.json`;\n- The main process picks the first-frame theme color before creating the window.\n",
  "docs/product/29-target-design-spec.md":
    "# Target design\n\n## Authentication\n- Session cookie `ca_session`, valid for 14 days;\n- Reset links expire after 15 minutes;\n- Image captcha after 3 failed sign-ins.\n",
  "docs/api/captcha.md":
    "# Captcha API\n\n`POST /api/captcha` returns `{ id, svg }`; `POST /api/captcha/verify` returns `{ ok }`.\nOne SMS per number every 60 seconds.\n",
};

/** Body lines of the shared-understanding file; its Chinese headings are parse keys and stay. */
const UNDERSTANDING_EN: readonly (readonly [string, string])[] = [
  [
    "把登录与账户这块做扎实：验证码、密码重置超时，再看企业微信登录。",
    "Make sign-in solid: captcha and reset timeouts first, then WeCom sign-in.",
  ],
  [
    "不碰支付；桌面外壳的改动只做性能与持久化，不改交互。",
    "No payments; desktop-shell work covers performance and persistence only, not interaction.",
  ],
  [
    "正在做：Cy 在改密码超时（等你批准写 .env）；Bob 的两项已待审查。下一步：验证码两项派给 Ada，然后开企业微信登录的讨论。",
    "Now: Cy is on the reset timeout (waiting for your .env approval); Bob's two tasks are in review. Next: hand the two captcha tasks to Ada, then discuss WeCom sign-in.",
  ],
  [
    "企业微信登录是否要支持扫码？还没有定。",
    "Should WeCom sign-in support QR codes? Not decided yet.",
  ],
];

/** Replace every whole display string the table knows, in place. Map keys are left alone. */
export function localizeSeedToEnglish(state: MockState): void {
  const seen = new WeakSet<object>();
  const visit = (value: unknown): unknown => {
    if (typeof value === "string") {
      if (value.startsWith("<!doctype html>")) {
        return HTML_EN.reduce((text, [zh, en]) => text.replaceAll(zh, en), value);
      }
      return EN[value] ?? value;
    }
    if (value === null || typeof value !== "object" || seen.has(value)) return value;
    seen.add(value);
    if (value instanceof Map) {
      for (const [k, v] of value) value.set(k, visit(v));
    } else if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) value[i] = visit(value[i]);
    } else if (!(value instanceof Set) && Object.isExtensible(value)) {
      const record = value as Record<string, unknown>;
      for (const key of Object.keys(record)) {
        const next = visit(record[key]);
        if (next !== record[key]) {
          try {
            record[key] = next;
          } catch {
            // A frozen or read-only field keeps its original text.
          }
        }
      }
    }
    return value;
  };
  visit(state);

  // The project's own language drives Host-authored text (context titles,
  // scripted agent lines), so the English demo speaks English throughout.
  if (state.project) (state.project as { language: string }).language = "en";

  // The work records are read back from the seeded `.work/*.yaml`, so their
  // scalar values are translated there too (quoted or plain, whole value only).
  for (const [path, content] of state.files) {
    if (!path.endsWith(".yaml") || typeof content !== "string") continue;
    if (path === ".work/project.yaml") {
      state.files.set(path, content.replace(/^language: zh$/m, "language: en"));
      continue;
    }
    const next = content.replace(
      /(:[ \t]+|-[ \t]+)(?:"((?:[^"\\]|\\.)*)"|([^\s"'#][^\n#]*?))[ \t]*$/gm,
      (whole, lead: string, quoted?: string, plain?: string) => {
        const raw = quoted !== undefined ? (JSON.parse(`"${quoted}"`) as string) : (plain ?? "");
        const en = EN[raw];
        return en === undefined ? whole : `${lead}${JSON.stringify(en)}`;
      },
    );
    // Inline forms: `{"draft":"待明确"}` and `[高, 中, 低]`.
    const inline = next
      .replace(/"([^"\n]*[\u4e00-\u9fff][^"\n]*)"/g, (whole, raw: string) =>
        EN[raw] === undefined ? whole : JSON.stringify(EN[raw]),
      )
      .replace(
        /\[([^\]\n]*[\u4e00-\u9fff][^\]\n]*)\]/g,
        (_whole, list: string) =>
          `[${list
            .split(",")
            .map((item) => {
              const raw = item.trim();
              return EN[raw] === undefined ? raw : JSON.stringify(EN[raw]);
            })
            .join(", ")}]`,
      );
    if (inline !== content) state.files.set(path, inline);
  }

  for (const [path, content] of state.files) {
    if (typeof content !== "string") continue;
    const whole = FILES_EN[path];
    if (whole !== undefined) {
      state.files.set(path, whole);
    } else if (path.endsWith("understanding/project.md")) {
      state.files.set(
        path,
        UNDERSTANDING_EN.reduce((text, [zh, en]) => text.replaceAll(zh, en), content),
      );
    } else if (path.endsWith(".json") && /[\u4e00-\u9fff]/.test(content)) {
      try {
        const data: unknown = JSON.parse(content);
        const holder = { data };
        visit(holder);
        state.files.set(path, `${JSON.stringify(holder.data, null, 2)}\n`);
      } catch {
        // Not JSON after all: leave it as seeded.
      }
    }
  }
}
