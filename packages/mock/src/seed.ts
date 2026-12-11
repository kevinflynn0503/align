import { SEED_DOCUMENTS } from "./seed-docs/index.js";

const docsFor = (area: string) => SEED_DOCUMENTS.filter((d) => d.area === area).map((d) => d.path);
import type { Agent, Area, BoardClaim, BoardEntry, ContextResource, Task } from "@align/contracts";

import { seedRecords } from "./seed-records.js";
import type { MockState } from "./state.js";
import { seedWorkbenchExtensions } from "./workbench-extensions.js";
import { MODULE_TYPE, stateOf, TASK_TYPE, WORK_TYPES } from "./work-types.js";

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

/** The project itself is the root of the work tree, as `.work/nodes.yaml` keeps it. */
export const ROOT_ID = "align";

const scope = { workType: MODULE_TYPE, workState: "active" };

const areas: Area[] = [
  {
    id: ROOT_ID,
    title: "Align",
    parentId: null,
    owner: null,
    paths: [],
    dir: "",
    summary: "账户中心与桌面客户端：登录、验证码、桌面外壳与性能。",
    docs: docsFor(ROOT_ID),
    workType: "project",
    workState: "active",
    ownerLabel: "",
  },
  {
    id: "auth",
    title: "登录与账户",
    parentId: ROOT_ID,
    owner: { kind: "agent", id: "ada" },
    paths: ["apps/api/src/auth/**", "packages/auth/**"],
    dir: "",
    summary: "注册、登录、会话、密码与二次验证。",
    docs: [
      ".work/modules/auth.md",
      ".work/decisions/auth.md",
      ".work/notes/auth.md",
      "docs/product/29-target-design-spec.md",
      ...docsFor("auth"),
    ],
    ...scope,
    ownerLabel: "Ada",
  },
  {
    id: "captcha",
    title: "验证码",
    parentId: "auth",
    owner: null,
    paths: ["packages/auth/src/captcha/**"],
    dir: "",
    summary: "图形与短信验证码；限流规则见 decisions。",
    docs: [
      ".work/modules/captcha.md",
      ".work/decisions/captcha.md",
      ".work/notes/captcha.md",
      "docs/api/captcha.md",
      ...docsFor("captcha"),
    ],
    ...scope,
    ownerLabel: "",
  },
  {
    id: "shell",
    title: "桌面外壳",
    parentId: ROOT_ID,
    owner: { kind: "agent", id: "bob" },
    paths: ["apps/desktop/**", "packages/ui/src/shell/**"],
    dir: "",
    summary: "窗口、侧栏、顶栏、主题与窗口状态持久化。",
    docs: [
      ".work/modules/shell.md",
      ".work/decisions/shell.md",
      ".work/notes/shell.md",
      ...docsFor("shell"),
    ],
    ...scope,
    ownerLabel: "Bob",
  },
  {
    id: "perf",
    title: "性能",
    parentId: ROOT_ID,
    owner: null,
    paths: [],
    dir: "",
    summary: "启动时间与大列表渲染。",
    // A document a human registered that has since been deleted: dispatch skips it.
    docs: [
      ".work/modules/perf.md",
      ".work/decisions/perf.md",
      ".work/notes/perf.md",
      "docs/perf/startup-budget.md",
      ...docsFor("perf"),
    ],
    ...scope,
    ownerLabel: "",
  },
];

const agents: Agent[] = [
  {
    id: "ada",
    name: "Ada",
    provider: "claude-code",
    model: "claude-sonnet-4.5",
    instructions: "你负责登录与账户这个节点。改动前先读节点的 README 与 decisions。",
    isolation: "worktree",
    effort: "",
    archived: false,
  },
  {
    id: "bob",
    name: "Bob",
    provider: "codex",
    model: "gpt-5",
    instructions: "你负责桌面外壳。只改 apps/desktop 与 packages/ui/src/shell。",
    isolation: "worktree",
    effort: "high",
    archived: false,
  },
  {
    id: "cy",
    name: "Cy",
    provider: "opencode",
    model: "kimi-k2",
    instructions: "通用 Worker。",
    isolation: "worktree",
    effort: "",
    archived: false,
  },
];

const task = (
  id: string,
  title: string,
  areaId: string,
  status: Task["status"],
  over: Partial<Task> = {},
): Task => ({
  id,
  title,
  areaId,
  parentId: null,
  status,
  assignee: null,
  acceptance: "",
  createdAt: minutesAgo(600),
  updatedAt: minutesAgo(30),
  workType: TASK_TYPE,
  workState: stateOf(status),
  // the owner label is the assigned Agent's name; an unassigned task inherits from its node
  ownerLabel: agents.find((a) => a.id === over.assignee?.id)?.name ?? "",
  ...over,
});

const tasks: Task[] = [
  // tasks born from a record hang under it, the way the real Host links the two
  task("t-captcha-img", "加图形验证码", "R-1", "running", {
    assignee: { kind: "agent", id: "bob" },
    acceptance: "登录页错误 3 次后出现图形验证码；单元测试覆盖生成与校验。",
  }),
  task("t-captcha-sms", "加短信验证码", "captcha", "todo", {
    acceptance: "支持国内号码；60 秒限流；测试覆盖限流。",
  }),
  task("t-pwd-timeout", "改密码流程超时", "B-2", "waiting", {
    assignee: { kind: "agent", id: "cy" },
    acceptance: "重置链接 15 分钟过期；过期后提示重新发送。",
  }),
  task("t-sidebar-persist", "侧栏折叠状态持久化", "shell", "review", {
    acceptance: "重启后侧栏保持上次折叠状态。",
  }),
  task("t-theme-flash", "深色主题启动闪白", "B-1", "todo", {
    acceptance: "深色模式下冷启动首帧不出现白色。",
  }),
  task("t-window-bounds", "记住窗口位置与大小", "R-3", "done", {
    updatedAt: minutesAgo(120),
  }),
  task("t-startup", "冷启动时间降到 1.5s 内", "perf", "todo", {
    acceptance: "M1 上 5 次冷启动平均 ≤ 1.5s。",
  }),
];

/** Context metadata the mock layers over the documents the areas list; absent = adopted, unverified. */
export const CONTEXT_META: Readonly<
  Record<string, Pick<ContextResource, "status" | "verifiedAt">>
> = {
  ".work/modules/auth.md": { verifiedAt: "2026-12-01" },
  ...Object.fromEntries(
    SEED_DOCUMENTS.filter((d) => d.verifiedAt).map((d) => [d.path, { verifiedAt: d.verifiedAt }]),
  ),
  ".work/decisions/auth.md": { verifiedAt: "2026-12-01" },
  ".work/notes/auth.md": { status: "draft" },
  ".work/notes/captcha.md": { status: "archived", verifiedAt: "2026-06-10" },
};

/** The feedback collection of `.work/feedback/index.json`, registered as the project's 用户反馈. */
export const FEEDBACK_PATH = ".work/feedback/index.json";

export const FEEDBACK_RESOURCE: ContextResource = {
  id: "feedback",
  title: "用户反馈",
  path: FEEDBACK_PATH,
  kind: "feedback",
  ownerId: ROOT_ID,
  state: "reference",
};

/** A 1×1 PNG: the smallest image the Host's asset reader can hand back. */
const PNG_1X1 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";

const feedbackAssets: Record<string, string> = {
  ".work/feedback/assets/wechat-toolbar.png": PNG_1X1,
  ".work/feedback/assets/wechat-toolbar-dark.png": PNG_1X1,
  ".work/feedback/assets/codex-clipboard-tree.png": PNG_1X1,
};

/** What the mock's `readContextAsset` answers for a seeded image path; `undefined` for anything else. */
export function seedFeedbackAsset(path: string): string | undefined {
  return feedbackAssets[path];
}

const feedbackCollection = {
  schema: "align-feedback/v1",
  sources: [
    {
      id: "source-wechat-0907",
      kind: "image",
      origin: {
        kind: "wechat_screenshot",
        date: "2026-09-07",
        speakers_note: "群里两位试用的朋友，已匿名。",
      },
    },
    {
      id: "source-chat-0908",
      kind: "message",
      text: "反馈页滚动的时候，顶部的筛选条会透出下面的卡片，看着像坏了。",
      origin: { kind: "cursor_user_message", date: "2026-09-08", role: "user" },
    },
    {
      id: "source-chat-0909",
      kind: "message",
      text: "任务卡上看不出是谁在做，得点进去才知道。卡片上放个头像吧。",
      origin: { kind: "cursor_user_message", date: "2026-09-09", role: "user" },
    },
  ],
  assets: [
    {
      id: "asset-toolbar",
      path: ".work/feedback/assets/wechat-toolbar.png",
      mime_type: "image/png",
    },
    {
      id: "asset-toolbar-dark",
      path: ".work/feedback/assets/wechat-toolbar-dark.png",
      mime_type: "image/png",
    },
    {
      id: "asset-tree",
      path: ".work/feedback/assets/codex-clipboard-tree.png",
      mime_type: "image/png",
    },
  ],
  items: [
    {
      id: "feedback-toolbar-bleed",
      title: "反馈工具栏透出滚动卡片",
      source_id: "source-wechat-0907",
      content: [
        {
          type: "text",
          text: "反馈那一页往下滚，标题和筛选之间会露出后面的卡片，深色主题下更明显。",
          speaker: "小周",
        },
        { type: "image", asset_id: "asset-toolbar" },
        { type: "text", text: "我这边也是，浅色也能看到一条一条的。", speaker: "阿禾" },
        { type: "image", asset_id: "asset-toolbar-dark" },
      ],
      metadata: {
        triage: { status: "unreviewed", applicability: "current" },
        analysis: {
          summary: "顶部标题与筛选应是一块不透明的连续表面，滚动时不透出卡片。",
          questions: ["核对深浅两套主题下的表现。"],
        },
      },
    },
    {
      id: "feedback-agent-avatar",
      title: "任务卡要带负责人头像",
      source_id: "source-chat-0909",
      content: [
        { type: "text", text: "任务卡上看不出是谁在做，得点进去才知道。卡片上放个头像吧。" },
      ],
      metadata: {
        triage: { status: "unreviewed", applicability: "current" },
        analysis: { summary: "看板卡底部显示「头像 名字 · 状态」。" },
      },
    },
    {
      id: "feedback-tree-view",
      title: "工作树想按模块折叠",
      source_id: "source-chat-0908",
      content: [
        {
          type: "text",
          text: "工作树一长就找不到东西了，能不能按模块折叠，只看我这周在跟的那几条。",
        },
        { type: "image", asset_id: "asset-tree" },
      ],
      metadata: {
        triage: { status: "reviewed", applicability: "current" },
        analysis: {
          summary: "树行的折叠只影响自己的子项；父级显示子项进度环。",
          questions: ["「我这周在跟的」是否指负责人是自己的记录？"],
        },
      },
    },
    {
      id: "feedback-run-status",
      title: "跑了多久要能一眼看见",
      source_id: "source-chat-0908",
      content: [
        {
          type: "text",
          text: "Agent 跑着的时候我想知道它跑了多久、改了几个文件，现在得翻日志。",
        },
      ],
      metadata: {
        triage: { status: "unreviewed", applicability: "unknown" },
        analysis: { summary: "任务详情的「执行」行显示运行状态、时长与改动数。" },
      },
    },
  ],
};

const files: Record<string, string> = {
  [FEEDBACK_PATH]: `${JSON.stringify(feedbackCollection, null, 2)}\n`,
  ".work/understanding/project.md": `# 共同理解

## 目标

<!-- source: human · 2026-09-05T02:00:00.000Z -->
把登录与账户这块做扎实：验证码、密码重置超时，再看企业微信登录。

## 边界与约束

<!-- source: agent · 2026-09-05T02:05:00.000Z -->
不碰支付；桌面外壳的改动只做性能与持久化，不改交互。

## 当前理解

<!-- source: agent · 2026-09-06T02:30:00.000Z -->
正在做：Cy 在改密码超时（等你批准写 .env）；Bob 的两项已待审查。下一步：验证码两项派给 Ada，然后开企业微信登录的讨论。

## 未决问题

<!-- source: agent · 2026-09-05T02:05:00.000Z -->
企业微信登录是否要支持扫码？还没有定。
`,
  ".work/project.yaml": `name: Align
repo: .
checks:
  - pnpm typecheck
  - pnpm test
defaultProvider: codex
coordinatorId: ada
language: zh
`,
  ".work/modules/auth.md": `# 登录与账户

## 目标
注册、登录、会话、密码重置、二次验证。

## 边界
不含用户资料页；不含第三方 OAuth（另开节点）。

## 接口约定
- 所有认证接口返回 \`{ ok, code, message }\`；
- 会话 cookie 名固定为 \`ca_session\`。
`,
  ".work/decisions/auth.md": `# 决策

## 2026-08-20 · 密码重置链接 15 分钟过期
理由：安全审计建议；与 SMS 验证码一致。

## 2026-08-12 · 会话用 cookie 不用 localStorage
理由：XSS 面更小；SSR 友好。
`,
  ".work/notes/auth.md": `# 登录备忘

- 限流用 Redis，本地用内存 fallback（测试环境）。
- 登录失败计数按 IP+账号联合键。
`,
  ".work/modules/captcha.md": `# 验证码

图形验证码走 svg-captcha；短信走 provider 抽象层。
`,
  ".work/decisions/captcha.md": `# 决策

## 2026-08-25 · 图形验证码在第 3 次失败后出现
理由：平衡体验与暴力破解防护。
`,
  ".work/notes/captcha.md": `# 验证码备忘

- 短信通道先接阿里云，预留 provider 切换。
- 图形验证码图片缓存 5 分钟，避免频繁生成。
`,
  ".work/modules/shell.md": `# 桌面外壳

Electron 主进程 + 渲染进程外壳：窗口、侧栏、顶栏、主题。

## 约定
- 窗口状态存 \`userData/window-state.json\`；
- 主题首帧颜色由主进程在创建窗口前决定。
`,
  ".work/decisions/shell.md": `# 决策

## 2026-09-02 · 窗口状态只存本机
理由：窗口坐标与侧栏状态因机器而异，不应写入仓库 \`.work/\`。

## 2026-08-28 · 深色主题首帧由主进程决定
理由：渲染进程加载前就确定背景色，避免启动闪白。
`,
  ".work/notes/shell.md": `# 桌面外壳备忘

- 多显示器拔插后，窗口坐标越界时回到主屏居中。
- 侧栏折叠状态与窗口尺寸写在同一个文件里。
`,
  ".work/modules/perf.md": `# 性能

启动时间与大列表渲染。

## 目标
- M1 机型冷启动平均不超过 1.5 秒；
- 1,000 行工作树滚动保持 60 帧。

## 边界
不含网络请求优化；重型可视化依赖按需懒加载。
`,
  ".work/decisions/perf.md": `# 决策

## 2026-09-04 · Mermaid 与 Excalidraw 按需加载
理由：两者合计超过 2 MB，放入主入口会拖慢冷启动。
`,
  ".work/notes/perf.md": `# 性能备忘

- 冷启动采样用 5 次平均值，排除第一次。
- 主进程同步读取 window-state 约占 400ms。
`,
  ...Object.fromEntries(SEED_DOCUMENTS.map((d) => [d.path, d.content.zh])),
  "README.md": "# Align\n\n账号中心：登录、短信验证码、桌面外壳与性能。\n",
  "docs/product/29-target-design-spec.md": `# 目标设计

## 认证
- 会话 cookie 名 \`ca_session\`，有效期 14 天；
- 密码重置链接 15 分钟过期；
- 连续登录失败 3 次后要求图形验证码。
`,
  "docs/api/captcha.md": `# 验证码接口

\`POST /api/captcha\` 返回 \`{ id, svg }\`；\`POST /api/captcha/verify\` 返回 \`{ ok }\`。
短信通道每号码 60 秒一条。
`,
  "apps/desktop/src/main/index.ts": "export const main = () => {};\n",
  "apps/api/src/auth/reset.ts": "export const RESET_LINK_TTL = 900;\n",
  "packages/auth/src/captcha/index.ts": "export const captcha = () => {};\n",
};

function seedBoard(state: MockState): void {
  const entries: BoardEntry[] = [
    {
      id: "board-auth-decision",
      seq: 1,
      scopeType: "channel",
      scopeId: "auth",
      kind: "decision",
      summary: "图形验证码统一走 svg-captcha，在连续登录失败 3 次后触发；限流规则以决策文档为准。",
      authorAgentId: "ada",
      taskId: "t-captcha-img",
      refs: [".work/decisions/captcha.md", "docs/api/captcha.md"],
      createdAt: minutesAgo(55),
    },
    {
      id: "board-shell-decision",
      seq: 2,
      scopeType: "channel",
      scopeId: "shell",
      kind: "decision",
      summary: "侧栏折叠状态并入 userData/window-state.json，由主进程在窗口首帧前同步读取。",
      authorAgentId: "bob",
      authorRunId: "run-sidebar",
      taskId: "t-sidebar-persist",
      refs: [".work/modules/shell.md", "apps/desktop/src/main/index.ts"],
      createdAt: minutesAgo(45),
    },
    {
      id: "board-shell-handoff",
      seq: 3,
      scopeType: "channel",
      scopeId: "shell",
      kind: "handoff",
      summary:
        "侧栏折叠状态持久化已完成并提交审查（typecheck/test 全绿），深色主题防闪白可复用同一窗口初始化入口。",
      authorAgentId: "bob",
      authorRunId: "run-sidebar",
      taskId: "t-sidebar-persist",
      refs: ["apps/desktop/src/main/index.ts", ".work/modules/shell.md"],
      createdAt: minutesAgo(40),
    },
    {
      id: "board-auth-handoff",
      seq: 4,
      scopeType: "channel",
      scopeId: "auth",
      kind: "handoff",
      summary: "密码重置链接 15 分钟过期校验已就绪，待人工批准写 .env 后即可跑通过期测试交审。",
      authorAgentId: "cy",
      authorRunId: "run-pwd",
      taskId: "t-pwd-timeout",
      refs: ["apps/api/src/auth/reset.ts", ".work/decisions/auth.md"],
      createdAt: minutesAgo(14),
    },
    {
      id: "board-auth-progress",
      seq: 5,
      scopeType: "channel",
      scopeId: "auth",
      kind: "progress",
      summary: "已完成图形验证码生成与会话绑定骨架，正在补齐连续失败 3 次触发阈值与单测。",
      authorAgentId: "bob",
      authorRunId: "run-captcha",
      taskId: "t-captcha-img",
      refs: ["packages/auth/src/captcha/index.ts"],
      createdAt: minutesAgo(10),
    },
    {
      id: "board-shell-progress",
      seq: 6,
      scopeType: "channel",
      scopeId: "shell",
      kind: "progress",
      summary: "已明确本轮桌面外壳聚焦持久化与深色模式冷启动防闪白，不调整主交互布局。",
      authorAgentId: "ada",
      taskId: "t-theme-flash",
      refs: [".work/modules/shell.md"],
      createdAt: minutesAgo(6),
    },
  ];
  state.boardEntries = entries;
  state.boardSeq = entries.length;

  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const claims: BoardClaim[] = [
    {
      id: "claim-run-captcha",
      runId: "run-captcha",
      taskId: "t-captcha-img",
      agentId: "bob",
      channelId: "auth",
      paths: ["packages/auth/src/captcha/index.ts", "packages/auth/src/captcha/**"],
      claimedAt: minutesAgo(10),
      expiresAt,
    },
    {
      id: "claim-run-pwd",
      runId: "run-pwd",
      taskId: "t-pwd-timeout",
      agentId: "cy",
      channelId: "auth",
      paths: ["apps/api/src/auth/reset.ts"],
      claimedAt: minutesAgo(20),
      expiresAt,
    },
  ];
  for (const claim of claims) state.boardClaims.set(claim.runId, claim);
}

/** A plausible mid-flight project: one running, one waiting, one in review; Ada coordinates. */
export function seed(state: MockState): void {
  state.project = {
    id: ROOT_ID,
    name: "Align",
    repoRoot: "/Users/me/align",
    dataMode: "workflow",
    workTypes: WORK_TYPES,
    checks: ["pnpm typecheck", "pnpm test"],
    defaultProvider: "codex",
    coordinatorId: "ada",
    language: "zh",
  };
  for (const a of areas) state.areas.set(a.id, a);
  for (const a of agents) state.agents.set(a.id, a);
  for (const t of tasks) state.tasks.set(t.id, t);
  for (const [path, content] of Object.entries(files)) state.files.set(path, content);
  seedRecords(state);
  seedWorkbenchExtensions(state);
  seedBoard(state);
}

/** Documents registered onto nodes ("上下文就近"), including one that is not on disk. */
export const seedAreaDocs = {
  auth: "docs/product/29-target-design-spec.md",
  captcha: "docs/api/captcha.md",
  /** Registered on `perf` but missing from the file tree, so a dispatch skips it. */
  missing: "docs/perf/startup-budget.md",
} as const;

export const seedTaskIds = {
  running: "t-captcha-img",
  waiting: "t-pwd-timeout",
  review: "t-sidebar-persist",
  todo: "t-captcha-sms",
  unowned: "t-startup",
} as const;
