import type { Run, TimelineEvent } from "@align/contracts";

import type { MockState } from "./state.js";

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

type Lang = "zh" | "en";

/** Both halves of one seeded tool call, so the conversation folds them like a live one. */
function tool(
  id: string,
  at: string,
  name: string,
  category: "read" | "edit" | "other",
  input: unknown,
  output: string,
  ms: number,
): TimelineEvent[] {
  return [
    { kind: "tool", at, id, name, category, input, status: "running" },
    { kind: "tool", at, id, name, category, input, status: "ok", output, durationMs: ms },
  ];
}

const say = (at: string, role: "human" | "agent", text: string): TimelineEvent => ({
  kind: "message",
  at,
  role,
  text,
});

interface Turn {
  readonly id: string;
  readonly startMin: number;
  readonly events: (t: (minutesAgo: number) => string) => TimelineEvent[];
  readonly summary: string;
}

const COPY = {
  zh: {
    q1: "这周登录和桌面端还有哪些风险？",
    boardOut:
      "登录与账户：2 项进行中；验证码：图形验证码 Bob 正在做，短信待开始；桌面外壳：侧栏持久化待审查；性能：启动预算无人认领。",
    resetOut: "- 重置链接 15 分钟过期\n- 单次使用",
    a1: [
      "我看了看板和各节点的决策，按频道说一下现状：",
      "",
      "**登录与账户**",
      "- Cy 在做「改密码流程超时」，卡在等你批准写入 `.env`（`RESET_LINK_TTL=900`）。这是目前唯一的**阻塞**，批准后大约 20 分钟能跑通过期测试。",
      "",
      "**验证码**",
      "- Bob 正在做「加图形验证码」，进度正常；「加短信验证码」还没开始，依赖图形验证码的限流模块。",
      "",
      "**桌面外壳**",
      "- Bob 的「侧栏折叠状态持久化」已完成，typecheck 和 test 都过了，**等你审查**。它沿用了窗口状态文件，没有新开一份。",
      "",
      "**性能**",
      "- 「启动时间预算」还没有负责人，也没有指派的 Agent，这是最大的隐性风险。",
      "",
      "建议下一步：1）先批准 Cy 的 `.env` 请求；2）审查侧栏持久化；3）把启动预算指给 Bob，等他做完图形验证码。",
    ].join("\n"),
    q2: "好，先按你说的来。另外产品想加「支持 GitHub 登录」，帮我拆一下。",
    readFile: "# 登录与账户\n\n## 边界\n不含用户资料页；不含第三方 OAuth（另开节点）。",
    a2a: "读完了登录节点的边界：第三方 OAuth 当时被明确划在外面，所以我把 GitHub 登录放进现有的「登录与账户」节点下做成独立任务，不另开节点。拆成三步，每步都能单独验证：",
    a2b: "你确认后我就写入「登录与账户」的任务列表并派发。有两点我先按默认处理，有不同意见告诉我：回调地址只允许白名单域名；GitHub 邮箱未验证时不允许自动绑定已有账号。",
    t1: "接入 GitHub OAuth 回调",
    t1a: "授权码 + PKCE；回调地址走白名单；失败时回到登录页并给出明确提示；单元测试覆盖成功、取消、state 不匹配三种情况。",
    t2: "账号绑定与首次登录",
    t2a: "已验证邮箱匹配到已有账号时提示绑定；没有匹配时创建新账号；绑定关系可在设置里解除。",
    t3: "登录页加 GitHub 按钮并补文案",
    t3a: "登录页出现 GitHub 入口；加载与失败状态可见；中英文案齐全。",
    q3: "邮箱没验证的情况，决定不自动绑定，记下来。",
    editSummary: "追加一条决策",
    a3: [
      "已记录到 `.work/decisions/auth.md`：",
      "",
      "> **GitHub 登录：邮箱未验证时不自动绑定已有账号**。理由：避免他人用未验证邮箱接管账号；用户可在登录后手动绑定。",
      "",
      "「账号绑定与首次登录」的验收条件已按此对齐，之后派给它的 Agent 会读到这条决策。",
    ].join("\n"),
  },
  en: {
    q1: "What are the risks on sign-in and the desktop app this week?",
    boardOut:
      "Sign-in & accounts: 2 in progress; Captcha: image captcha with Bob, SMS not started; Desktop shell: sidebar persistence awaiting review; Performance: startup budget unowned.",
    resetOut: "- Reset links expire after 15 minutes\n- Single use",
    a1: [
      "I read the board and each node's decisions. Here is where things stand, by channel:",
      "",
      "**Sign-in & accounts**",
      '- Cy is on "Password reset timeout" and is waiting for you to approve a write to `.env` (`RESET_LINK_TTL=900`). This is the only **blocker** right now; once approved, the expiry test should pass in about 20 minutes.',
      "",
      "**Captcha**",
      '- Bob is on "Add image captcha" and it is on track. "Add SMS captcha" has not started and depends on the rate limiter from the image captcha.',
      "",
      "**Desktop shell**",
      '- Bob finished "Persist sidebar collapse"; typecheck and tests pass and it is **waiting for your review**. It reuses the window-state file instead of adding a new one.',
      "",
      "**Performance**",
      '- "Startup time budget" has no owner and no assigned Agent. This is the biggest quiet risk.',
      "",
      "Suggested next steps: 1) approve Cy's `.env` request; 2) review the sidebar change; 3) give the startup budget to Bob once the image captcha is done.",
    ].join("\n"),
    q2: 'OK, let\'s do that. Also, product wants "Sign in with GitHub". Can you break it down?',
    readFile:
      "# Sign-in & accounts\n\n## Boundary\nNo profile page; no third-party OAuth (separate node).",
    a2a: 'I read the node\'s boundary: third-party OAuth was explicitly kept out, so I put GitHub sign-in under the existing "Sign-in & accounts" node as separate tasks instead of opening a new node. Three steps, each verifiable on its own:',
    a2b: "Confirm and I will write these into the Sign-in & accounts task list and dispatch them. Two things I defaulted, tell me if you disagree: the callback URL only allows allow-listed domains, and an unverified GitHub email never auto-links to an existing account.",
    t1: "Wire up the GitHub OAuth callback",
    t1a: "Authorization code + PKCE; callback on an allow-list; on failure return to sign-in with a clear message; unit tests cover success, cancel and state mismatch.",
    t2: "Account linking and first sign-in",
    t2a: "A verified email matching an account prompts to link; no match creates a new account; the link can be removed in settings.",
    t3: "Add the GitHub button and copy to the sign-in page",
    t3a: "The sign-in page shows a GitHub entry; loading and failure states are visible; Chinese and English copy are complete.",
    inboxTitle: "Support GitHub sign-in",
    inboxBody: 'Ada proposes 3 new tasks under "Sign-in & accounts".',
    q3: "For unverified emails, we won't auto-link. Write that down.",
    editSummary: "Append a decision",
    a3: [
      "Recorded in `.work/decisions/auth.md`:",
      "",
      "> **GitHub sign-in: never auto-link an existing account on an unverified email.** Reason: stops someone taking over an account with an unverified address; users can link manually after signing in.",
      "",
      'The acceptance criteria of "Account linking and first sign-in" are aligned with it, and any Agent that picks it up will read this decision.',
    ].join("\n"),
  },
} as const;

/**
 * A lived-in coordinator history for the demo: the person asks Ada about risks,
 * has a feature broken down into a pending plan, and has a decision recorded.
 * The coordinator screen reads these from the Run stream (chat Runs have no
 * task or conversation) and from pending proposals in the inbox.
 */
export function seedCoordinatorChat(state: MockState, lang: Lang = "zh"): void {
  const c = COPY[lang];
  const add = (
    id: string,
    startMin: number,
    endMin: number,
    summary: string,
    events: TimelineEvent[],
  ) => {
    const run: Run = {
      id,
      taskId: "",
      agentId: "ada",
      workspaceId: "",
      model: "claude-sonnet-4.5",
      effort: "",
      outcome: "done",
      startedAt: ago(startMin),
      endedAt: ago(endMin),
      summary,
      changedFiles: 0,
      lastActivity: ago(endMin),
      purpose: "chat",
    };
    state.runs.set(id, run);
    state.events.set(id, [
      { kind: "turn", at: ago(startMin), phase: "started", turnId: `turn-${id}` },
      ...events,
      {
        kind: "turn",
        at: ago(endMin),
        phase: "stopped",
        turnId: `turn-${id}`,
        stopReason: "end_turn",
      },
      { kind: "status", at: ago(endMin), outcome: "done", summary },
    ]);
  };

  add("run-chat-risks", 1270, 1266, c.a1.split("\n")[0]!, [
    say(ago(1270), "human", c.q1),
    ...tool("c1", ago(1269.5), "board_read", "other", {}, c.boardOut, 240),
    ...tool(
      "c2",
      ago(1269),
      "Read",
      "read",
      { file_path: ".work/decisions/auth.md" },
      c.resetOut,
      130,
    ),
    say(ago(1267), "agent", c.a1),
  ]);

  const plan = [
    c.a2a,
    "",
    `1. **${c.t1}**  \n   ${c.t1a}`,
    `2. **${c.t2}**  \n   ${c.t2a}`,
    `3. **${c.t3}**  \n   ${c.t3a}`,
    "",
    c.a2b,
  ].join("\n");
  add("run-chat-github", 310, 305, c.a2a, [
    say(ago(310), "human", c.q2),
    ...tool(
      "c3",
      ago(309),
      "Read",
      "read",
      { file_path: ".work/modules/auth.md" },
      c.readFile,
      120,
    ),
    say(ago(307), "agent", plan),
  ]);

  add("run-chat-decision", 95, 93, c.q3, [
    say(ago(95), "human", c.q3),
    ...tool(
      "c4",
      ago(94),
      "Edit",
      "edit",
      { file_path: ".work/decisions/auth.md" },
      c.editSummary,
      380,
    ),
    say(ago(93), "agent", c.a3),
  ]);
}
