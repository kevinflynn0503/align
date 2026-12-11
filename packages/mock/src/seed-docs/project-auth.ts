/*
 * Project documents for the Account Center v2 demo scenario: project-level
 * product and architecture documents plus the "auth" and "captcha" channel
 * standards and designs. Every document exists in Chinese and English.
 */
import { docPage, type Bi, type Lang, type SeedDocument } from "../seed-html.js";

const t = (zh: string, en: string): Bi => ({ zh, en });

/** A table from a header row and body rows (cells are HTML). */
const tb = (head: string[], rows: string[][]) =>
  `<table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
    .join("")}</table>`;
/** A flow diagram: boxes joined by arrows. */
const fl = (...steps: string[]) =>
  `<div class="flow">${steps
    .map((s) => `<span class="box">${s}</span>`)
    .join('<span class="arrow">→</span>')}</div>`;
const ul = (...items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
const kpis = (...items: [string, string][]) =>
  `<div class="grid2">${items.map(([v, l]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join("")}</div>`;
const tag = (s: string) => `<span class="tag">${s}</span>`;
const callout = (s: string) => `<div class="callout">${s}</div>`;
const pre = (s: string) => `<pre>${s}</pre>`;

interface Sec {
  readonly h: Bi;
  readonly b: Bi;
}
const sec = (h: Bi, b: Bi): Sec => ({ h, b });

const page = (
  path: string,
  area: string,
  title: Bi,
  meta: Bi,
  lead: Bi,
  sections: readonly Sec[],
  verifiedAt?: string,
): SeedDocument => {
  const build = (lang: Lang) =>
    docPage(
      lang,
      meta[lang],
      title[lang],
      lead[lang],
      sections.map((s) => `<h2>${s.h[lang]}</h2>\n${s.b[lang]}`).join("\n"),
    );
  return {
    path,
    area,
    title,
    content: { zh: build("zh"), en: build("en") },
    ...(verifiedAt ? { verifiedAt } : {}),
  };
};

/** Markdown with § standing in for a backtick. */
const md = (path: string, area: string, title: Bi, content: Bi): SeedDocument => ({
  path,
  area,
  title,
  content: { zh: content.zh.replaceAll("§", "`"), en: content.en.replaceAll("§", "`") },
  verifiedAt: "2026-12-03",
});

const prd = page(
  "docs/product/prd.html",
  "align",
  t("产品需求文档 · 账户中心 v2", "PRD · Account Center v2"),
  t(
    "产品 · 2026-11-20 · 负责人 Ada · 状态 已评审",
    "Product · 2026-11-20 · Owner Ada · Status Reviewed",
  ),
  t(
    "账户中心 v2 把 Web 与桌面端的登录、找回密码和账户安全合并到一套服务，目标是把登录失败率从 6% 降到 2% 以下，并让账户被盗申诉量下降一半。",
    "Account Center v2 merges sign-in, password recovery and account security for web and desktop into one service. It aims to cut the sign-in failure rate from 6% to under 2% and halve account-takeover appeals.",
  ),
  [
    sec(
      t("1. 背景与问题", "1. Background and problem"),
      t(
        `<p>v1 的账户系统由 Web 站点和桌面客户端各自实现，会话、限流、找回密码的规则互不相同。2026 年 Q3 的数据暴露出三类问题：</p>${tb(
          ["问题", "数据（2026-09 至 2026-10）", "影响"],
          [
            ["登录失败率高", "6.1%（Web 5.4%，桌面 7.9%）", "每周约 3,800 次失败后放弃"],
            ["找回密码链路长", "完成率 58%，平均耗时 6 分 40 秒", "客服每周 220 单与找回相关"],
            ["暴力尝试", "每日 4.2 万次异常登录请求，1.3% 命中弱口令", "每月 30+ 起账户被盗申诉"],
            ["两端会话不通", "桌面端登录后打开 Web 需重新登录", "NPS 备注里出现 41 次"],
          ],
        )}${callout("核心判断：失败多数不是密码错误，而是验证码收不到、重置链接过期和桌面端会话丢失，三者都能通过统一服务与更清晰的反馈解决。")}`,
        `<p>In v1 the web site and the desktop client each implemented their own accounts, so session, rate-limit and recovery rules diverge. Q3 2026 data shows three groups of problems:</p>${tb(
          ["Problem", "Data (Sep to Oct 2026)", "Impact"],
          [
            [
              "High sign-in failure rate",
              "6.1% (web 5.4%, desktop 7.9%)",
              "About 3,800 abandoned attempts per week",
            ],
            [
              "Long recovery path",
              "58% completion, 6 min 40 s on average",
              "220 recovery-related tickets per week",
            ],
            [
              "Brute-force attempts",
              "42,000 abnormal sign-in requests per day, 1.3% hit weak passwords",
              "30+ account-takeover appeals per month",
            ],
            [
              "Sessions not shared",
              "Signing in on desktop, then opening web, requires signing in again",
              "41 mentions in NPS comments",
            ],
          ],
        )}${callout("Key finding: most failures are not wrong passwords. They are codes that never arrive, expired reset links and lost desktop sessions. A single service with clearer feedback addresses all three.")}`,
      ),
    ),
    sec(
      t("2. 目标与指标", "2. Goals and KPIs"),
      t(
        `${kpis(["6% → 2%", "登录失败率"], ["58% → 85%", "找回密码完成率"], ["< 2 分钟", "找回密码平均耗时"], ["−50%", "账户被盗申诉量"])}${tb(
          ["指标", "基线", "v2.0 目标", "统计口径"],
          [
            ["登录失败率", "6.1%", "≤ 2%", "失败请求 / 登录请求，剔除机器人流量"],
            ["验证码到达率（邮件）", "91%", "≥ 98%", "30 秒内送达"],
            ["P95 登录接口耗时", "820 ms", "≤ 400 ms", "网关口径"],
            ["跨端会话复用率", "0%", "≥ 90%", "桌面登录后 Web 免登录"],
          ],
        )}`,
        `${kpis(["6% → 2%", "Sign-in failure rate"], ["58% → 85%", "Recovery completion"], ["< 2 min", "Average recovery time"], ["−50%", "Takeover appeals"])}${tb(
          ["Metric", "Baseline", "v2.0 target", "Definition"],
          [
            [
              "Sign-in failure rate",
              "6.1%",
              "≤ 2%",
              "Failed / total sign-in requests, bots excluded",
            ],
            ["Email code delivery rate", "91%", "≥ 98%", "Delivered within 30 s"],
            ["P95 sign-in latency", "820 ms", "≤ 400 ms", "Measured at the gateway"],
            [
              "Cross-client session reuse",
              "0%",
              "≥ 90%",
              "Web needs no sign-in after desktop sign-in",
            ],
          ],
        )}`,
      ),
    ),
    sec(
      t("3. 用户故事", "3. User stories"),
      t(
        ul(
          "作为新用户，我用邮箱收一个 6 位验证码就能完成注册和登录，不必先想密码。",
          "作为老用户，我在桌面端登录后打开网页版不需要再登录一次。",
          "作为忘记密码的用户，我点击邮件里的链接后在 2 分钟内设置好新密码，并看到明确的过期提示。",
          "作为开发者，我想用 GitHub 账号登录，并能在设置里解除绑定。",
          "作为管理员，我能在后台看到异常登录的来源 IP 和被限流的账号。",
        ),
        ul(
          "As a new user, I sign up and sign in with a 6-digit email code, without choosing a password first.",
          "As a returning user, I do not have to sign in again on the web after signing in on desktop.",
          "As a user who forgot a password, I set a new one within 2 minutes of clicking the email link, and I am told clearly when the link has expired.",
          "As a developer, I sign in with GitHub and can unlink it in settings.",
          "As an administrator, I see the source IPs of abnormal sign-ins and which accounts are rate limited.",
        ),
      ),
    ),
    sec(
      t("4. 范围", "4. Scope"),
      t(
        `${tb(
          ["功能", "优先级", "版本", "负责频道"],
          [
            ["邮箱验证码登录 / 注册", "P0", "v2.0", "登录与账户"],
            ["密码登录与会话（ca_session，14 天）", "P0", "v2.0", "登录与账户"],
            ["图形验证码（连续失败 3 次触发）", "P0", "v2.0", "验证码"],
            ["短信验证码（60 秒限流）", "P1", "v2.0", "验证码"],
            ["密码找回（链接 15 分钟、单次有效）", "P0", "v2.0", "登录与账户"],
            ["GitHub 登录", "P1", "v2.1", "登录与账户"],
            ["桌面端会话互通", "P1", "v2.1", "登录与账户"],
            ["设备管理与异常登录提醒", "P2", "v2.2", "登录与账户"],
            ["企业 SSO（SAML）", "P2", "暂不排期", "—"],
          ],
        )}<h3>不做的事</h3>${ul("用户资料页改版（单独立项）", "手机号作为唯一账号标识", "第三方登录中除 GitHub 外的其他提供方", "密码强度之外的合规审计报表")}`,
        `${tb(
          ["Feature", "Priority", "Release", "Channel"],
          [
            ["Email code sign-in and sign-up", "P0", "v2.0", "Sign-in and accounts"],
            [
              "Password sign-in and session (ca_session, 14 days)",
              "P0",
              "v2.0",
              "Sign-in and accounts",
            ],
            ["Image captcha (after 3 failed sign-ins)", "P0", "v2.0", "Captcha"],
            ["SMS code (60-second limit)", "P1", "v2.0", "Captcha"],
            [
              "Password recovery (link valid 15 min, single use)",
              "P0",
              "v2.0",
              "Sign-in and accounts",
            ],
            ["GitHub sign-in", "P1", "v2.1", "Sign-in and accounts"],
            ["Desktop session sharing", "P1", "v2.1", "Sign-in and accounts"],
            ["Device management and abnormal sign-in alerts", "P2", "v2.2", "Sign-in and accounts"],
            ["Enterprise SSO (SAML)", "P2", "Not scheduled", "—"],
          ],
        )}<h3>Out of scope</h3>${ul("Profile page redesign (separate project)", "Phone number as the only account identifier", "Identity providers other than GitHub", "Compliance audit reports beyond password strength")}`,
      ),
    ),
    sec(
      t("5. 验收标准", "5. Acceptance criteria"),
      t(
        ul(
          "邮箱验证码 30 秒内送达的比例不低于 98%，验证码 10 分钟内有效，错误 5 次后失效。",
          "同一 IP + 账号连续失败 3 次后必须出现图形验证码，通过后才能继续提交。",
          "重置链接 15 分钟后失效且只能使用一次，重复使用返回明确的错误码。",
          "所有接口返回 {ok, code, message}，错误码与文档一致。",
          "压测 800 登录请求/秒下 P95 ≤ 400 ms，错误率 ≤ 0.1%。",
          "每个 P0 功能有自动化测试，登录主路径有 E2E 用例并在发布前全部通过。",
        ),
        ul(
          "At least 98% of email codes arrive within 30 seconds; codes are valid for 10 minutes and invalidated after 5 wrong attempts.",
          "After 3 consecutive failures for the same IP and account, an image captcha is required before the next submit.",
          "A reset link expires after 15 minutes and works once; reuse returns a specific error code.",
          "Every endpoint returns {ok, code, message} and error codes match the documentation.",
          "Under 800 sign-in requests per second, P95 is at most 400 ms and the error rate at most 0.1%.",
          "Every P0 feature has automated tests, and the sign-in main path has E2E cases that all pass before release.",
        ),
      ),
    ),
    sec(
      t("6. 风险", "6. Risks"),
      t(
        tb(
          ["风险", "可能性", "影响", "应对"],
          [
            ["邮件服务商送达率波动", "中", "高", "双服务商，主备自动切换；监控 30 秒送达率"],
            ["短信渠道被刷", "高", "中", "60 秒限流、验证码前置、日额度告警"],
            ["桌面端会话互通引入安全漏洞", "中", "高", "v2.1 单独安全评审，令牌绑定设备"],
            ["图形验证码影响转化", "中", "中", "仅在 3 次失败后触发，监测放弃率，见验证码策略"],
          ],
        ),
        tb(
          ["Risk", "Likelihood", "Impact", "Mitigation"],
          [
            [
              "Email provider delivery fluctuates",
              "Medium",
              "High",
              "Two providers with automatic failover; monitor the 30-second delivery rate",
            ],
            [
              "SMS channel abuse",
              "High",
              "Medium",
              "60-second limit, captcha first, daily quota alerts",
            ],
            [
              "Desktop session sharing introduces a vulnerability",
              "Medium",
              "High",
              "Separate security review in v2.1; device-bound tokens",
            ],
            [
              "Image captcha hurts conversion",
              "Medium",
              "Medium",
              "Trigger only after 3 failures and watch abandonment; see the captcha strategy",
            ],
          ],
        ),
      ),
    ),
    sec(
      t("7. 时间线", "7. Timeline"),
      t(
        tb(
          ["阶段", "时间", "产出"],
          [
            ["设计与评审", "2026-08 至 2026-09", "PRD、架构、认证流程"],
            ["v2.0 开发", "2026-10 至 2026-11", "邮箱登录、验证码、找回密码"],
            ["灰度与发布", "2026-12-08 起 2 周", "10% → 50% → 100%"],
            ["v2.1", "2027-01 至 2027-02", "GitHub 登录、桌面会话互通"],
          ],
        ),
        tb(
          ["Phase", "When", "Output"],
          [
            ["Design and review", "Aug to Sep 2026", "PRD, architecture, auth flows"],
            ["v2.0 build", "Oct to Nov 2026", "Email sign-in, captcha, recovery"],
            ["Rollout", "2 weeks from 2026-12-08", "10% → 50% → 100%"],
            ["v2.1", "Jan to Feb 2027", "GitHub sign-in, desktop session sharing"],
          ],
        ),
      ),
    ),
  ],
  "2026-12-02",
);

const system = page(
  "docs/architecture/system.html",
  "align",
  t("系统架构", "System architecture"),
  t("架构 · 2026-11-18 · 负责人 Bob", "Architecture · 2026-11-18 · Owner Bob"),
  t(
    "账户中心 v2 由一个无状态的认证服务、Redis 会话与限流层、PostgreSQL 账户库和邮件 / 短信 provider 层组成，Web 与桌面端通过同一组 HTTP 接口接入。",
    "Account Center v2 consists of a stateless auth service, a Redis session and rate-limit layer, a PostgreSQL account database and an email / SMS provider layer. Web and desktop use the same HTTP API.",
  ),
  [
    sec(
      t("1. 系统上下文", "1. System context"),
      t(
        `${fl("Web 站点", "桌面客户端")}${fl("API 网关（TLS、WAF）")}${fl("认证服务 auth-service", "Redis（会话 / 限流 / 验证码）", "PostgreSQL（账户）")}${fl("邮件 provider", "短信 provider", "GitHub OAuth")}<p>网关只做 TLS 终止、WAF 和基础限流；账户语义全部在认证服务内。认证服务无状态，可水平扩展。</p>`,
        `${fl("Web site", "Desktop client")}${fl("API gateway (TLS, WAF)")}${fl("auth-service", "Redis (session / rate limit / captcha)", "PostgreSQL (accounts)")}${fl("Email provider", "SMS provider", "GitHub OAuth")}<p>The gateway only terminates TLS and applies the WAF and coarse limits. All account semantics live in the auth service, which is stateless and scales horizontally.</p>`,
      ),
    ),
    sec(
      t("2. 组件与职责", "2. Components and responsibilities"),
      t(
        tb(
          ["组件", "职责", "负责频道", "技术"],
          [
            [
              "auth-service",
              "登录、注册、找回密码、会话签发与校验",
              "登录与账户",
              "Node 22 + Fastify",
            ],
            [
              "captcha 模块",
              "图形验证码生成与校验、短信 / 邮件验证码下发",
              "验证码",
              "svg-captcha + provider 抽象层",
            ],
            [
              "rate-limiter",
              "按 IP、账号、IP+账号 三个维度计数与封禁",
              "登录与账户",
              "Redis + Lua 脚本",
            ],
            ["session-store", "ca_session 会话存取、续期、撤销", "登录与账户", "Redis"],
            ["account-db", "账户、凭据哈希、OAuth 绑定、审计日志", "登录与账户", "PostgreSQL 16"],
            ["notifier", "邮件与短信发送、重试、主备切换", "验证码", "provider 接口"],
          ],
        ),
        tb(
          ["Component", "Responsibility", "Channel", "Technology"],
          [
            [
              "auth-service",
              "Sign-in, sign-up, recovery, session issue and validation",
              "Sign-in and accounts",
              "Node 22 + Fastify",
            ],
            [
              "captcha module",
              "Image captcha generation and verification; SMS / email code delivery",
              "Captcha",
              "svg-captcha + provider layer",
            ],
            [
              "rate-limiter",
              "Counting and blocking per IP, account and IP+account",
              "Sign-in and accounts",
              "Redis + Lua scripts",
            ],
            [
              "session-store",
              "Reading, renewing and revoking ca_session",
              "Sign-in and accounts",
              "Redis",
            ],
            [
              "account-db",
              "Accounts, credential hashes, OAuth links, audit log",
              "Sign-in and accounts",
              "PostgreSQL 16",
            ],
            [
              "notifier",
              "Email and SMS delivery, retries, failover",
              "Captcha",
              "Provider interface",
            ],
          ],
        ),
      ),
    ),
    sec(
      t("3. 登录数据流", "3. Sign-in data flow"),
      t(
        `${fl("客户端提交账号", "网关限流", "rate-limiter 查询失败计数")}${fl("计数 ≥ 3？要求图形验证码", "校验密码哈希（argon2id）", "写入 Redis 会话")}${fl("Set-Cookie ca_session（14 天）", "返回 {ok, code, message}")}<p>失败计数的键是 <code>fail:{ip}:{account}</code>，15 分钟滑动窗口；成功登录后清零。会话只存一个不透明的随机 ID，用户信息放在 Redis 值里。</p>`,
        `${fl("Client submits credentials", "Gateway rate limit", "rate-limiter reads failure count")}${fl("Count ≥ 3? require image captcha", "Verify password hash (argon2id)", "Write session to Redis")}${fl("Set-Cookie ca_session (14 days)", "Return {ok, code, message}")}<p>The failure counter key is <code>fail:{ip}:{account}</code> with a 15-minute sliding window and is cleared on success. The session holds only an opaque random ID; user data lives in the Redis value.</p>`,
      ),
    ),
    sec(
      t("4. 存储", "4. Storage"),
      t(
        tb(
          ["数据", "存储", "保留", "说明"],
          [
            ["会话", "Redis", "14 天滑动", "键 sess:{id}，可按用户批量撤销"],
            ["失败计数 / 限流", "Redis", "15 分钟 – 24 小时", "Lua 原子递增"],
            ["验证码", "Redis", "5 – 10 分钟", "只存哈希，不存明文"],
            ["账户 / 凭据", "PostgreSQL", "永久", "密码 argon2id，邮箱唯一索引"],
            ["审计日志", "PostgreSQL → 对象存储", "热 90 天，冷 2 年", "登录、改密、解绑"],
          ],
        ),
        tb(
          ["Data", "Store", "Retention", "Notes"],
          [
            ["Sessions", "Redis", "14 days sliding", "Key sess:{id}; revocable in bulk per user"],
            ["Failure counters / limits", "Redis", "15 min – 24 h", "Atomic increments via Lua"],
            ["Captcha / codes", "Redis", "5 – 10 min", "Hash only, never plaintext"],
            [
              "Accounts / credentials",
              "PostgreSQL",
              "Permanent",
              "argon2id passwords, unique email index",
            ],
            [
              "Audit log",
              "PostgreSQL → object storage",
              "Hot 90 days, cold 2 years",
              "Sign-in, password change, unlink",
            ],
          ],
        ),
      ),
    ),
    sec(
      t("5. 部署与环境", "5. Deployment and environments"),
      t(
        tb(
          ["环境", "实例", "数据", "用途"],
          [
            ["local", "单进程 + 内存 fallback", "SQLite / 假 provider", "开发与单测"],
            ["staging", "2 × auth-service，Redis 单节点", "脱敏数据", "联调、E2E、压测"],
            [
              "production",
              "6 × auth-service（3 可用区），Redis 哨兵，PG 主从",
              "真实数据",
              "灰度 10% → 50% → 100%",
            ],
          ],
        ),
        tb(
          ["Environment", "Instances", "Data", "Purpose"],
          [
            [
              "local",
              "Single process, in-memory fallback",
              "SQLite / fake providers",
              "Development and unit tests",
            ],
            [
              "staging",
              "2 × auth-service, single Redis node",
              "Masked data",
              "Integration, E2E, load tests",
            ],
            [
              "production",
              "6 × auth-service (3 zones), Redis Sentinel, PG primary-replica",
              "Real data",
              "Rollout 10% → 50% → 100%",
            ],
          ],
        ),
      ),
    ),
    sec(
      t("6. 安全模型", "6. Security model"),
      t(
        ul(
          "密码用 argon2id（m=64MB，t=3）；绝不记录密码和验证码明文。",
          "ca_session 为 HttpOnly、Secure、SameSite=Lax；服务端会话，可随时撤销。",
          "所有改状态的接口要求 CSRF 令牌；OAuth 回调校验 state。",
          "限流按 IP、账号、IP+账号三层，Redis 不可用时降级为严格的内存限流而不是放行。",
          "审计日志只追加；管理员查看账户需要二次确认并留痕。",
        ),
        ul(
          "Passwords use argon2id (m=64 MB, t=3); passwords and codes are never logged in plaintext.",
          "ca_session is HttpOnly, Secure and SameSite=Lax; sessions are server-side and revocable at any time.",
          "State-changing endpoints require a CSRF token; the OAuth callback validates state.",
          "Rate limits apply per IP, account and IP+account; if Redis is down the service degrades to strict in-memory limits rather than allowing traffic.",
          "The audit log is append-only; administrators viewing an account must confirm and leave a trace.",
        ),
      ),
    ),
    sec(
      t("7. 可观测性", "7. Observability"),
      t(
        tb(
          ["信号", "指标", "告警阈值"],
          [
            ["登录成功率", "auth_signin_total{result}", "5 分钟内低于 96%"],
            ["接口耗时", "auth_latency_ms P95", "高于 500 ms 持续 10 分钟"],
            ["验证码送达", "notifier_delivery_seconds", "30 秒送达率低于 95%"],
            ["限流命中", "ratelimit_block_total", "较 7 日均值上升 5 倍"],
          ],
        ),
        tb(
          ["Signal", "Metric", "Alert threshold"],
          [
            ["Sign-in success", "auth_signin_total{result}", "Below 96% over 5 minutes"],
            ["Latency", "auth_latency_ms P95", "Above 500 ms for 10 minutes"],
            ["Code delivery", "notifier_delivery_seconds", "30-second delivery below 95%"],
            ["Rate-limit hits", "ratelimit_block_total", "5× the 7-day average"],
          ],
        ),
      ),
    ),
    sec(
      t("8. 待决问题", "8. Open questions"),
      t(
        ul(
          "桌面端会话互通使用设备码流程还是自定义协议回调？（v2.1 前决定）",
          "邮件备用服务商选哪家，是否需要独立发信域名？",
          "审计日志冷存储的合规保留期是否需要延长到 3 年？",
        ),
        ul(
          "Should desktop session sharing use the device-code flow or a custom protocol callback? (Decide before v2.1.)",
          "Which backup email provider, and does it need a separate sending domain?",
          "Does the cold audit-log retention need to be extended to 3 years for compliance?",
        ),
      ),
    ),
  ],
  "2026-12-01",
);

const competitors = page(
  "docs/research/competitors.html",
  "align",
  t("竞品分析 · 登录体验", "Competitor analysis · Sign-in experience"),
  t("调研 · 2026-09-12 · 负责人 Cy", "Research · 2026-09-12 · Owner Cy"),
  t(
    "对比四款主流产品的登录方式、验证码策略、找回流程和错误文案，总结哪些做法值得在账户中心 v2 采用，哪些要避开。",
    "A comparison of four mainstream products across sign-in methods, captcha policy, recovery flows and error copy, with what Account Center v2 should adopt and avoid.",
  ),
  [
    sec(
      t("1. 方法", "1. Method"),
      t(
        ul(
          "对象：Notion、Linear、Figma、GitHub 的 Web 登录页（2026-09 版本）。",
          "每款产品按同一脚本走 6 条路径：正确登录、错误密码 ×3、验证码触发、找回密码、第三方登录、邮件链接过期。",
          "记录步骤数、耗时、文案，并在 3 种网络（正常、弱网、弱网 + 邮件延迟）下各走 5 次。",
          "漏斗数据来自公开的产品博客与第三方报告，仅作量级参考。",
        ),
        ul(
          "Subjects: the web sign-in pages of Notion, Linear, Figma and GitHub (September 2026 versions).",
          "Each product was walked through the same six paths: correct sign-in, wrong password ×3, captcha trigger, recovery, third-party sign-in and expired email link.",
          "We recorded step count, time and copy, five runs each on three networks (normal, slow, slow plus delayed email).",
          "Funnel figures come from public product blogs and third-party reports and give order of magnitude only.",
        ),
      ),
    ),
    sec(
      t("2. 登录方式与验证码", "2. Sign-in methods and captcha"),
      t(
        tb(
          ["维度", "Notion", "Linear", "Figma", "GitHub"],
          [
            [
              "主登录方式",
              "邮箱验证码 / Google",
              "邮箱魔法链接 / Google",
              "邮箱密码 / Google",
              "用户名密码",
            ],
            ["第三方登录", "Google、Apple", "Google、GitHub", "Google、SSO", "Passkey、SSO"],
            ["验证码触发", "多次失败后", "几乎不出现", "异常环境触发", "可疑环境触发"],
            ["验证码形式", "第三方行为验证", "无", "图片点选", "拼图 + 邮件验证"],
            ["两步验证", "可选", "可选", "可选", "强制推广"],
            ["平均登录步骤", "3", "2", "3", "3"],
          ],
        ),
        tb(
          ["Dimension", "Notion", "Linear", "Figma", "GitHub"],
          [
            [
              "Primary method",
              "Email code / Google",
              "Email magic link / Google",
              "Email + password / Google",
              "Username + password",
            ],
            [
              "Third-party sign-in",
              "Google, Apple",
              "Google, GitHub",
              "Google, SSO",
              "Passkey, SSO",
            ],
            [
              "Captcha trigger",
              "After repeated failures",
              "Almost never",
              "Unusual environment",
              "Suspicious environment",
            ],
            [
              "Captcha form",
              "Third-party behavioural check",
              "None",
              "Image selection",
              "Puzzle + email verification",
            ],
            ["Two-factor", "Optional", "Optional", "Optional", "Strongly promoted"],
            ["Average sign-in steps", "3", "2", "3", "3"],
          ],
        ),
      ),
    ),
    sec(
      t("3. 找回与错误文案", "3. Recovery and error copy"),
      t(
        tb(
          ["维度", "Notion", "Linear", "Figma", "GitHub"],
          [
            ["找回入口", "登录页同屏", "无需找回（无密码）", "登录页链接", "登录页链接"],
            ["链接有效期", "10 分钟", "10 分钟", "60 分钟", "3 小时"],
            ["链接过期提示", "提示并一键重发", "提示并一键重发", "仅显示“无效”", "提示并要求重走"],
            [
              "密码错误文案",
              "“邮箱或密码不正确”",
              "—",
              "“Incorrect email or password”",
              "“Incorrect username or password.”",
            ],
            ["限流文案", "“稍后再试”（无时长）", "—", "带倒计时", "“Too many attempts”（无时长）"],
          ],
        ),
        tb(
          ["Dimension", "Notion", "Linear", "Figma", "GitHub"],
          [
            [
              "Recovery entry",
              "Same screen as sign-in",
              "None needed (passwordless)",
              "Link on sign-in page",
              "Link on sign-in page",
            ],
            ["Link lifetime", "10 min", "10 min", "60 min", "3 h"],
            [
              "Expired link message",
              "Explains and offers resend",
              "Explains and offers resend",
              "Only “invalid”",
              "Explains, restart required",
            ],
            [
              "Wrong password copy",
              "“Email or password is incorrect”",
              "—",
              "“Incorrect email or password”",
              "“Incorrect username or password.”",
            ],
            [
              "Rate-limit copy",
              "“Try again later” (no duration)",
              "—",
              "With countdown",
              "“Too many attempts” (no duration)",
            ],
          ],
        ),
      ),
    ),
    sec(
      t("4. 漏斗数据（量级参考）", "4. Funnel figures (order of magnitude)"),
      t(
        `${tb(
          ["阶段", "密码登录", "邮箱验证码 / 魔法链接"],
          [
            ["进入登录页", "100%", "100%"],
            ["提交账号", "88%", "91%"],
            ["完成验证", "82%", "86%"],
            ["登录成功", "79%", "84%"],
          ],
        )}<p>无密码方案整体高出约 5 个百分点；但邮件延迟超过 60 秒时，放弃率翻倍。</p>`,
        `${tb(
          ["Stage", "Password sign-in", "Email code / magic link"],
          [
            ["Reach sign-in page", "100%", "100%"],
            ["Submit identity", "88%", "91%"],
            ["Complete verification", "82%", "86%"],
            ["Signed in", "79%", "84%"],
          ],
        )}<p>Passwordless converts about 5 points better overall, but abandonment doubles when the email takes longer than 60 seconds.</p>`,
      ),
    ),
    sec(
      t("5. 结论：采用与避免", "5. Takeaways: adopt and avoid"),
      t(
        `<h3>采用</h3>${ul("邮箱验证码作为主路径，密码为次要路径（Notion、Linear）", "链接过期时说明原因并提供一键重发（Notion、Linear）", "限流文案带倒计时（Figma）", "验证码只在风险信号出现后触发（Linear 的克制）")}<h3>避免</h3>${ul("过期只显示“无效”（Figma）", "限流不说明时长（Notion、GitHub）", "拼图类验证码在手机和桌面客户端上难以操作（GitHub）", "链接有效期超过 1 小时（Figma、GitHub）")}`,
        `<h3>Adopt</h3>${ul("Email code as the main path, password as secondary (Notion, Linear)", "Explain why a link expired and offer one-click resend (Notion, Linear)", "Rate-limit copy with a countdown (Figma)", "Show a captcha only after a risk signal (Linear’s restraint)")}<h3>Avoid</h3>${ul("“Invalid” as the only expiry message (Figma)", "Rate limits without a duration (Notion, GitHub)", "Puzzle captchas that are hard to operate on mobile and desktop clients (GitHub)", "Link lifetimes beyond one hour (Figma, GitHub)")}`,
      ),
    ),
  ],
  "2026-11-05",
);

const roadmap = page(
  "docs/product/roadmap.html",
  "align",
  t("路线图", "Roadmap"),
  t("产品 · 2026-11-25 · 负责人 Ada", "Product · 2026-11-25 · Owner Ada"),
  t(
    "按季度排列账户中心 v2 的里程碑、依赖和发布标准，v2.0 在 2026 年 12 月灰度发布，v2.1 与 v2.2 在 2027 年上半年。",
    "Quarterly milestones, dependencies and release criteria for Account Center v2: v2.0 rolls out in December 2026, v2.1 and v2.2 follow in H1 2027.",
  ),
  [
    sec(
      t("1. 里程碑", "1. Milestones"),
      t(
        tb(
          ["季度", "里程碑", "负责人", "状态"],
          [
            ["2026 Q3", "PRD 与架构评审通过", "Ada", `${tag("已完成")}`],
            ["2026 Q4", "邮箱验证码登录与会话（v2.0）", "Bob", `${tag("进行中")}`],
            ["2026 Q4", "图形验证码与限流（v2.0）", "Cy", `${tag("进行中")}`],
            ["2026 Q4", "密码找回（v2.0）", "Bob", `${tag("待评审")}`],
            ["2027 Q1", "GitHub 登录（v2.1）", "Cy", `${tag("未开始")}`],
            ["2027 Q1", "桌面端会话互通（v2.1）", "Bob", `${tag("未开始")}`],
            ["2027 Q2", "设备管理与异常登录提醒（v2.2）", "Ada", `${tag("未开始")}`],
          ],
        ),
        tb(
          ["Quarter", "Milestone", "Owner", "Status"],
          [
            ["2026 Q3", "PRD and architecture approved", "Ada", `${tag("Done")}`],
            ["2026 Q4", "Email code sign-in and session (v2.0)", "Bob", `${tag("In progress")}`],
            ["2026 Q4", "Image captcha and rate limits (v2.0)", "Cy", `${tag("In progress")}`],
            ["2026 Q4", "Password recovery (v2.0)", "Bob", `${tag("In review")}`],
            ["2027 Q1", "GitHub sign-in (v2.1)", "Cy", `${tag("Not started")}`],
            ["2027 Q1", "Desktop session sharing (v2.1)", "Bob", `${tag("Not started")}`],
            [
              "2027 Q2",
              "Device management and abnormal sign-in alerts (v2.2)",
              "Ada",
              `${tag("Not started")}`,
            ],
          ],
        ),
      ),
    ),
    sec(
      t("2. 进度", "2. Progress"),
      t(
        `<p>v2.0 整体完成度约 70%。</p><div class="bar" style="width:70%"></div>${ul("登录与会话：已联调，剩余错误码对齐", "验证码：图形验证码完成，短信限流在开发", "找回密码：设计完成，开发排在下周")}`,
        `<p>v2.0 is about 70% complete.</p><div class="bar" style="width:70%"></div>${ul("Sign-in and session: integrated, error codes being aligned", "Captcha: image captcha done, SMS limiting in development", "Recovery: design done, development starts next week")}`,
      ),
    ),
    sec(
      t("3. 依赖", "3. Dependencies"),
      t(
        `${fl("邮件备用服务商接入", "邮箱验证码登录", "灰度发布")}${tb(
          ["依赖", "提供方", "需要时间", "风险"],
          [
            ["邮件备用服务商合同", "采购", "2026-12-10", "延期会使主备切换推迟到 v2.0.1"],
            ["短信渠道资质", "运营", "2026-12-12", "短信功能可在灰度后开启"],
            ["Redis 哨兵部署", "基础设施", "2026-12-05", "已完成"],
            ["桌面端发布窗口", "客户端团队", "2027-01-20", "决定 v2.1 的上线日"],
          ],
        )}`,
        `${fl("Backup email provider", "Email code sign-in", "Rollout")}${tb(
          ["Dependency", "Provided by", "Needed by", "Risk"],
          [
            [
              "Backup email provider contract",
              "Procurement",
              "2026-12-10",
              "A delay moves failover to v2.0.1",
            ],
            [
              "SMS channel qualification",
              "Operations",
              "2026-12-12",
              "SMS can be enabled after rollout",
            ],
            ["Redis Sentinel deployment", "Infrastructure", "2026-12-05", "Done"],
            ["Desktop release window", "Client team", "2027-01-20", "Sets the v2.1 launch date"],
          ],
        )}`,
      ),
    ),
    sec(
      t("4. 发布标准", "4. Release criteria"),
      t(
        ul(
          "所有 P0 验收标准通过，E2E 登录主路径 100% 通过。",
          "staging 压测 800 请求/秒，P95 ≤ 400 ms，错误率 ≤ 0.1%。",
          "灰度每档至少观察 48 小时：登录成功率不低于旧版，邮件 30 秒送达率 ≥ 98%。",
          "回滚演练完成，旧版登录路径可在 5 分钟内恢复。",
        ),
        ul(
          "All P0 acceptance criteria pass and the E2E sign-in main path passes 100%.",
          "Staging load test at 800 requests per second: P95 ≤ 400 ms and error rate ≤ 0.1%.",
          "Each rollout step is observed for at least 48 hours: sign-in success no lower than the old version and 30-second email delivery ≥ 98%.",
          "Rollback drill completed; the old sign-in path can be restored within 5 minutes.",
        ),
      ),
    ),
  ],
  "2026-12-04",
);

const adr = page(
  "docs/architecture/adr-session-storage.html",
  "align",
  t("架构决策记录 · 会话存储", "ADR · Session storage"),
  t(
    "决策 · 2026-10-08 · 状态 已采纳 · 决策人 Bob",
    "Decision · 2026-10-08 · Status Accepted · Decided by Bob",
  ),
  t(
    "会话采用服务端存储在 Redis 中，用不透明 ID 放入 ca_session cookie，而不是无状态 JWT。",
    "Sessions are stored server-side in Redis behind an opaque ID in the ca_session cookie, rather than as stateless JWTs.",
  ),
  [
    sec(
      t("1. 背景", "1. Context"),
      t(
        `<p>Web 与桌面端要共用一套会话，并且需要在“改密码”“发现异常”时立即让所有设备下线。账户中心 v2 预期 800 登录请求/秒，在线会话约 120 万。</p>${ul("必须支持服务端主动撤销", "单次校验延迟 ≤ 5 ms", "会话有效期 14 天，滑动续期")}`,
        `<p>Web and desktop share one session, and a password change or suspicious activity must sign out every device immediately. We expect 800 sign-in requests per second and about 1.2 million live sessions.</p>${ul("Server-side revocation is required", "Validation latency of at most 5 ms", "14-day validity with sliding renewal")}`,
      ),
    ),
    sec(
      t("2. 方案对比", "2. Options compared"),
      t(
        tb(
          ["维度", "A 无状态 JWT", "B Redis 服务端会话", "C PostgreSQL 会话表"],
          [
            ["主动撤销", "困难（需黑名单）", "删除键即可", "删除行即可"],
            ["校验延迟", "< 1 ms", "约 1–2 ms", "约 8–15 ms"],
            ["内存 / 存储成本", "无", "约 1.2 GB（120 万会话）", "约 600 MB 磁盘"],
            ["可用性依赖", "无", "Redis 哨兵", "主库"],
            ["泄露后风险", "令牌有效至过期", "可立即失效", "可立即失效"],
            ["实现复杂度", "低", "中", "中"],
          ],
        ),
        tb(
          [
            "Dimension",
            "A Stateless JWT",
            "B Redis server-side session",
            "C PostgreSQL session table",
          ],
          [
            ["Active revocation", "Hard (needs a deny list)", "Delete the key", "Delete the row"],
            ["Validation latency", "< 1 ms", "About 1–2 ms", "About 8–15 ms"],
            ["Memory / storage cost", "None", "About 1.2 GB (1.2M sessions)", "About 600 MB disk"],
            ["Availability dependency", "None", "Redis Sentinel", "Primary database"],
            [
              "Impact if leaked",
              "Valid until expiry",
              "Invalidated at once",
              "Invalidated at once",
            ],
            ["Complexity", "Low", "Medium", "Medium"],
          ],
        ),
      ),
    ),
    sec(
      t("3. 决策", "3. Decision"),
      t(
        `<p>采用方案 B。理由：撤销是硬性需求，JWT 黑名单会把无状态的优势抵消；PostgreSQL 的校验延迟无法满足 5 ms 预算；Redis 已用于限流，不引入新组件。</p>${callout("cookie 名固定为 <code>ca_session</code>，HttpOnly + Secure + SameSite=Lax，有效期 14 天，滑动续期。")}`,
        `<p>We choose option B. Revocation is a hard requirement and a JWT deny list would cancel the benefit of being stateless; PostgreSQL cannot meet the 5 ms budget; Redis is already used for rate limiting, so no new component is added.</p>${callout("The cookie name is fixed as <code>ca_session</code>: HttpOnly, Secure, SameSite=Lax, 14-day validity with sliding renewal.")}`,
      ),
    ),
    sec(
      t("4. 影响", "4. Consequences"),
      t(
        ul(
          "Redis 成为登录路径的强依赖：采用哨兵 + 跨可用区，故障时降级为只读校验已缓存会话，禁止新登录。",
          "会话键按用户建立二级索引，支持“登出所有设备”。",
          "桌面端使用同一会话令牌，v2.1 增加设备绑定。",
          "每月复盘一次内存占用，超过 2 GB 时评估分片。",
        ),
        ul(
          "Redis becomes a hard dependency of the sign-in path: Sentinel across zones, and on failure we degrade to validating cached sessions only and block new sign-ins.",
          "A per-user secondary index supports “sign out of all devices”.",
          "Desktop uses the same session token; v2.1 adds device binding.",
          "Memory use is reviewed monthly; sharding is evaluated above 2 GB.",
        ),
      ),
    ),
  ],
  "2026-10-12",
);

const authStd = md(
  ".work/standards/auth.md",
  "auth",
  t("登录频道开发规范", "Sign-in channel development standard"),
  t(
    `# 登录频道开发规范

适用范围：账户中心 v2 的登录与账户频道（§packages/auth§）。

## 目录结构

- §src/routes/§：只做参数解析与响应包装，不含业务逻辑
- §src/services/§：登录、注册、找回密码的业务逻辑
- §src/session/§：ca_session 的签发、校验、撤销
- §src/limits/§：限流与失败计数（Redis + 内存 fallback）
- §src/providers/§：邮件、GitHub OAuth 的适配
- §test/§：与 §src/§ 同构的测试目录

## 接口约定

- 所有端点返回 §{ ok, code, message }§，成功时 §code = "OK"§。
- 路径使用 §/api/auth/*§，动词放在最后一段，例如 §/api/auth/signin§。
- 状态码：参数错误 400，未登录 401，被限流 429，服务异常 500；业务失败统一 200 + §ok:false§。
- 会话 cookie 固定为 §ca_session§，有效期 14 天，HttpOnly、Secure、SameSite=Lax。

## 错误码

| code | 含义 | 用户可见文案 |
| --- | --- | --- |
| OK | 成功 | — |
| BAD_CREDENTIALS | 账号或密码错误 | 账号或密码不正确 |
| CAPTCHA_REQUIRED | 需要图形验证码 | 请输入图中的字符 |
| CODE_EXPIRED | 验证码已过期 | 验证码已过期，请重新获取 |
| LINK_EXPIRED | 重置链接已过期或已使用 | 链接已失效，请重新申请 |
| RATE_LIMITED | 被限流 | 尝试过于频繁，请 {n} 秒后再试 |

## 安全规则

1. 密码只用 argon2id 存储；日志、错误信息、埋点中不得出现密码、验证码、重置令牌。
2. 失败计数键为 IP + 账号，15 分钟滑动窗口，连续 3 次失败后要求图形验证码。
3. 重置链接 15 分钟过期、单次有效，使用后立即作废同账号其他未用链接。
4. 登录成功后必须轮换会话 ID，防止会话固定。
5. 不对外区分“账号不存在”和“密码错误”。

## 日志

- 使用结构化日志，必填字段：§requestId§、§route§、§code§、§durationMs§。
- 账号标识只记录 SHA-256 前 8 位，IP 完整记录。
- 登录、改密、解绑写入审计日志，不可修改。

## 测试要求

- 每个 service 函数有单元测试，覆盖成功、失败、限流三类分支。
- 每个端点至少一个集成测试，使用假 provider，禁止真实发送邮件。
- 登录主路径、找回密码、GitHub 登录各有一个 E2E 用例。
- 测试不依赖外部网络和真实 Redis（使用内存 fallback）。

## 评审清单

- [ ] 响应格式与错误码和本文档一致
- [ ] 没有在日志里输出敏感字段
- [ ] 新增的限流规则写入 §docs/design/auth-flow.html§
- [ ] 失败路径有测试，用户可见文案有中英文
- [ ] 无新增依赖，或依赖已评估许可证

## 完成定义

代码合并、测试通过、评审清单勾选完毕、接口文档已更新、在 staging 用真实流程走通一遍。
`,
    `# Sign-in channel development standard

Applies to the Sign-in and accounts channel of Account Center v2 (§packages/auth§).

## Directory layout

- §src/routes/§: parse parameters and wrap responses only; no business logic
- §src/services/§: sign-in, sign-up and recovery logic
- §src/session/§: issue, validate and revoke ca_session
- §src/limits/§: rate limits and failure counters (Redis + in-memory fallback)
- §src/providers/§: email and GitHub OAuth adapters
- §test/§: mirrors §src/§

## API conventions

- Every endpoint returns §{ ok, code, message }§; success uses §code = "OK"§.
- Paths use §/api/auth/*§ with the verb last, for example §/api/auth/signin§.
- Status codes: bad input 400, not signed in 401, rate limited 429, server fault 500; business failures are 200 with §ok:false§.
- The session cookie is §ca_session§, valid 14 days, HttpOnly, Secure, SameSite=Lax.

## Error codes

| code | Meaning | User-facing copy |
| --- | --- | --- |
| OK | Success | — |
| BAD_CREDENTIALS | Wrong account or password | Account or password is incorrect |
| CAPTCHA_REQUIRED | Image captcha needed | Enter the characters in the image |
| CODE_EXPIRED | Code expired | The code has expired. Request a new one |
| LINK_EXPIRED | Reset link expired or used | This link is no longer valid. Request a new one |
| RATE_LIMITED | Rate limited | Too many attempts. Try again in {n} seconds |

## Security rules

1. Store passwords with argon2id only; passwords, codes and reset tokens never appear in logs, errors or analytics.
2. The failure counter is keyed by IP + account over a 15-minute sliding window; 3 consecutive failures require an image captcha.
3. Reset links expire after 15 minutes and work once; using one voids the account's other unused links.
4. Rotate the session ID after every successful sign-in to prevent session fixation.
5. Never reveal whether an account exists versus a wrong password.

## Logging

- Use structured logs with required fields §requestId§, §route§, §code§, §durationMs§.
- Log only the first 8 characters of the SHA-256 of an account identifier; log IPs in full.
- Sign-in, password change and unlink go to the immutable audit log.

## Testing requirements

- Every service function has unit tests for success, failure and rate-limited branches.
- Every endpoint has at least one integration test using fake providers; real emails are never sent.
- The sign-in main path, recovery and GitHub sign-in each have one E2E case.
- Tests need no external network and no real Redis (use the in-memory fallback).

## Review checklist

- [ ] Response format and error codes match this document
- [ ] No sensitive field is logged
- [ ] New rate-limit rules are added to §docs/design/auth-flow.html§
- [ ] Failure paths are tested and user-facing copy exists in Chinese and English
- [ ] No new dependency, or its licence has been assessed

## Definition of done

Code merged, tests passing, review checklist ticked, API documentation updated, and the real flow walked through once on staging.
`,
  ),
);

const authFlow = page(
  "docs/design/auth-flow.html",
  "auth",
  t("认证流程设计", "Authentication flow design"),
  t("设计 · 2026-10-22 · 负责人 Bob", "Design · 2026-10-22 · Owner Bob"),
  t(
    "描述邮箱验证码登录、验证码插入时机、密码找回和 GitHub OAuth 四条流程，以及失败处理和限流规则。",
    "Describes four flows (email code sign-in, captcha insertion, password recovery, GitHub OAuth) plus failure handling and rate-limit rules.",
  ),
  [
    sec(
      t("1. 邮箱验证码登录", "1. Email code sign-in"),
      t(
        `${fl("输入邮箱", "POST /api/auth/code/send", "邮件下发 6 位码（10 分钟有效）")}${fl("输入验证码", "POST /api/auth/code/verify", "新用户则自动注册", "Set-Cookie ca_session")}<p>同一邮箱 60 秒内只能请求一次；错误 5 次后验证码作废。验证码只保存哈希。</p>`,
        `${fl("Enter email", "POST /api/auth/code/send", "Email delivers a 6-digit code (valid 10 min)")}${fl("Enter code", "POST /api/auth/code/verify", "New users are registered automatically", "Set-Cookie ca_session")}<p>One request per email per 60 seconds; the code is voided after 5 wrong attempts. Only the hash is stored.</p>`,
      ),
    ),
    sec(
      t("2. 图形验证码插入", "2. Captcha insertion"),
      t(
        `${fl("提交密码登录", "读取 fail:{ip}:{account}", "计数 < 3：继续校验")}${fl("计数 ≥ 3", "返回 CAPTCHA_REQUIRED + 验证码", "用户填写后重新提交", "校验通过才验证密码")}<p>验证码有效期 5 分钟，一次性使用。登录成功后失败计数清零。</p>`,
        `${fl("Submit password sign-in", "Read fail:{ip}:{account}", "Count < 3: continue verifying")}${fl("Count ≥ 3", "Return CAPTCHA_REQUIRED + captcha", "User fills it and resubmits", "Password is checked only if the captcha passes")}<p>A captcha is valid for 5 minutes and single use. A successful sign-in clears the failure counter.</p>`,
      ),
    ),
    sec(
      t("3. 密码找回", "3. Password recovery"),
      t(
        `${fl("输入邮箱", "POST /api/auth/reset/request（始终返回成功）", "邮件含重置链接")}${fl("点击链接（15 分钟内）", "GET /api/auth/reset/check", "设置新密码", "撤销该用户所有会话")}<p>链接 15 分钟过期、单次有效。接口对不存在的邮箱也返回成功，避免账号枚举。</p>`,
        `${fl("Enter email", "POST /api/auth/reset/request (always succeeds)", "Email contains the reset link")}${fl("Click link (within 15 min)", "GET /api/auth/reset/check", "Set a new password", "Revoke all of the user’s sessions")}<p>The link expires after 15 minutes and works once. The endpoint also succeeds for unknown emails to prevent account enumeration.</p>`,
      ),
    ),
    sec(
      t("4. GitHub OAuth（v2.1）", "4. GitHub OAuth (v2.1)"),
      t(
        `${fl("点击 GitHub 登录", "重定向 + state", "用户授权")}${fl("回调校验 state", "用 code 换令牌", "按已验证邮箱匹配账户", "已有账户则绑定，否则注册")}<p>只在 GitHub 返回已验证邮箱时才自动绑定；否则要求用户先用邮箱验证码登录再手动绑定。</p>`,
        `${fl("Click Sign in with GitHub", "Redirect + state", "User authorises")}${fl("Callback validates state", "Exchange code for token", "Match account by verified email", "Link if it exists, else register")}<p>We link automatically only when GitHub returns a verified email; otherwise the user must sign in with an email code first and link manually.</p>`,
      ),
    ),
    sec(
      t("5. 失败处理与用户文案", "5. Failure handling and user-facing copy"),
      t(
        tb(
          ["场景", "错误码", "用户看到的文案", "后续动作"],
          [
            ["密码错误", "BAD_CREDENTIALS", "账号或密码不正确", "失败计数 +1"],
            ["需要图形验证码", "CAPTCHA_REQUIRED", "请输入图中的字符后再试", "展示验证码"],
            ["验证码过期", "CODE_EXPIRED", "验证码已过期，请重新获取", "展示重发按钮"],
            ["重置链接失效", "LINK_EXPIRED", "链接已失效，请重新申请找回", "一键重发"],
            ["被限流", "RATE_LIMITED", "尝试过于频繁，请 60 秒后再试", "显示倒计时"],
            [
              "邮件服务不可用",
              "PROVIDER_DOWN",
              "邮件暂时发不出去，请稍后再试",
              "自动切换备用服务商",
            ],
          ],
        ),
        tb(
          ["Scenario", "Code", "User-facing copy", "Follow-up"],
          [
            [
              "Wrong password",
              "BAD_CREDENTIALS",
              "Account or password is incorrect",
              "Failure count +1",
            ],
            [
              "Captcha needed",
              "CAPTCHA_REQUIRED",
              "Enter the characters in the image and try again",
              "Show captcha",
            ],
            [
              "Code expired",
              "CODE_EXPIRED",
              "The code has expired. Request a new one",
              "Show resend button",
            ],
            [
              "Reset link invalid",
              "LINK_EXPIRED",
              "This link is no longer valid. Request a new one",
              "One-click resend",
            ],
            [
              "Rate limited",
              "RATE_LIMITED",
              "Too many attempts. Try again in 60 seconds",
              "Show countdown",
            ],
            [
              "Email provider down",
              "PROVIDER_DOWN",
              "We cannot send email right now. Try again shortly",
              "Fail over to backup provider",
            ],
          ],
        ),
      ),
    ),
    sec(
      t("6. 限流规则", "6. Rate-limit rules"),
      t(
        tb(
          ["维度", "窗口", "阈值", "动作"],
          [
            ["IP + 账号 登录失败", "15 分钟", "3 次", "要求图形验证码"],
            ["IP + 账号 登录失败", "15 分钟", "10 次", "锁定 15 分钟"],
            ["同一邮箱发码", "60 秒", "1 次", "返回 RATE_LIMITED"],
            ["同一 IP 发码", "1 小时", "20 次", "返回 RATE_LIMITED"],
            ["同一 IP 全部认证接口", "1 分钟", "120 次", "网关返回 429"],
          ],
        ),
        tb(
          ["Dimension", "Window", "Threshold", "Action"],
          [
            ["IP + account sign-in failures", "15 min", "3", "Require image captcha"],
            ["IP + account sign-in failures", "15 min", "10", "Lock for 15 minutes"],
            ["Code requests per email", "60 s", "1", "Return RATE_LIMITED"],
            ["Code requests per IP", "1 h", "20", "Return RATE_LIMITED"],
            ["All auth endpoints per IP", "1 min", "120", "Gateway returns 429"],
          ],
        ),
      ),
    ),
  ],
  "2026-12-03",
);

const authApi = page(
  "docs/api/auth-api.html",
  "auth",
  t("认证接口说明", "Authentication API reference"),
  t("接口 · 2026-11-10 · 负责人 Bob", "API · 2026-11-10 · Owner Bob"),
  t(
    "账户中心 v2 的认证接口：所有响应都是 {ok, code, message}，会话通过 ca_session cookie 传递。",
    "The authentication endpoints of Account Center v2. Every response is {ok, code, message}; the session travels in the ca_session cookie.",
  ),
  [
    sec(
      t("1. 端点一览", "1. Endpoints"),
      t(
        tb(
          ["方法", "路径", "说明", "需要登录"],
          [
            ["POST", "/api/auth/code/send", "发送邮箱验证码", "否"],
            ["POST", "/api/auth/code/verify", "校验验证码并登录", "否"],
            ["POST", "/api/auth/signin", "邮箱 + 密码登录", "否"],
            ["POST", "/api/auth/signout", "退出当前设备", "是"],
            ["POST", "/api/auth/reset/request", "申请重置链接", "否"],
            ["POST", "/api/auth/reset/confirm", "用链接令牌设置新密码", "否"],
            ["GET", "/api/auth/session", "读取当前会话", "是"],
          ],
        ),
        tb(
          ["Method", "Path", "Description", "Auth required"],
          [
            ["POST", "/api/auth/code/send", "Send an email code", "No"],
            ["POST", "/api/auth/code/verify", "Verify a code and sign in", "No"],
            ["POST", "/api/auth/signin", "Email + password sign-in", "No"],
            ["POST", "/api/auth/signout", "Sign out this device", "Yes"],
            ["POST", "/api/auth/reset/request", "Request a reset link", "No"],
            ["POST", "/api/auth/reset/confirm", "Set a new password with a link token", "No"],
            ["GET", "/api/auth/session", "Read the current session", "Yes"],
          ],
        ),
      ),
    ),
    sec(
      t("2. 登录示例", "2. Sign-in example"),
      t(
        `<p>请求：</p>${pre(`POST /api/auth/signin
{ "email": "lin@example.com", "password": "••••••••", "captchaId": "c_91f", "captcha": "k7Xq" }`)}<p>成功：</p>${pre(`200 OK
Set-Cookie: ca_session=…; Max-Age=1209600; HttpOnly; Secure; SameSite=Lax
{ "ok": true, "code": "OK", "message": "" }`)}<p>需要验证码：</p>${pre(`200 OK
{ "ok": false, "code": "CAPTCHA_REQUIRED", "message": "请输入图中的字符后再试",
  "captcha": { "id": "c_92a", "svg": "&lt;svg …&gt;" } }`)}`,
        `<p>Request:</p>${pre(`POST /api/auth/signin
{ "email": "lin@example.com", "password": "••••••••", "captchaId": "c_91f", "captcha": "k7Xq" }`)}<p>Success:</p>${pre(`200 OK
Set-Cookie: ca_session=…; Max-Age=1209600; HttpOnly; Secure; SameSite=Lax
{ "ok": true, "code": "OK", "message": "" }`)}<p>Captcha required:</p>${pre(`200 OK
{ "ok": false, "code": "CAPTCHA_REQUIRED", "message": "Enter the characters in the image and try again",
  "captcha": { "id": "c_92a", "svg": "&lt;svg …&gt;" } }`)}`,
      ),
    ),
    sec(
      t("3. 验证码与找回示例", "3. Code and recovery examples"),
      t(
        `${pre(`POST /api/auth/code/send
{ "email": "lin@example.com" }
→ { "ok": true, "code": "OK", "message": "" }

POST /api/auth/code/verify
{ "email": "lin@example.com", "code": "482913" }
→ { "ok": false, "code": "CODE_EXPIRED", "message": "验证码已过期，请重新获取" }

POST /api/auth/reset/confirm
{ "token": "rt_8c1…", "password": "••••••••" }
→ { "ok": false, "code": "LINK_EXPIRED", "message": "链接已失效，请重新申请" }`)}`,
        `${pre(`POST /api/auth/code/send
{ "email": "lin@example.com" }
→ { "ok": true, "code": "OK", "message": "" }

POST /api/auth/code/verify
{ "email": "lin@example.com", "code": "482913" }
→ { "ok": false, "code": "CODE_EXPIRED", "message": "The code has expired. Request a new one" }

POST /api/auth/reset/confirm
{ "token": "rt_8c1…", "password": "••••••••" }
→ { "ok": false, "code": "LINK_EXPIRED", "message": "This link is no longer valid. Request a new one" }`)}`,
      ),
    ),
    sec(
      t("4. 错误码", "4. Error codes"),
      t(
        tb(
          ["code", "HTTP", "含义"],
          [
            ["OK", "200", "成功"],
            ["BAD_REQUEST", "400", "参数缺失或格式错误"],
            ["BAD_CREDENTIALS", "200", "账号或密码错误"],
            ["CAPTCHA_REQUIRED", "200", "需要图形验证码"],
            ["CAPTCHA_INVALID", "200", "图形验证码错误"],
            ["CODE_EXPIRED", "200", "验证码过期或已作废"],
            ["LINK_EXPIRED", "200", "重置链接过期或已使用"],
            ["UNAUTHENTICATED", "401", "未登录或会话失效"],
            ["RATE_LIMITED", "429", "被限流，响应含 retryAfter 秒数"],
          ],
        ),
        tb(
          ["code", "HTTP", "Meaning"],
          [
            ["OK", "200", "Success"],
            ["BAD_REQUEST", "400", "Missing or malformed parameter"],
            ["BAD_CREDENTIALS", "200", "Wrong account or password"],
            ["CAPTCHA_REQUIRED", "200", "Image captcha required"],
            ["CAPTCHA_INVALID", "200", "Image captcha incorrect"],
            ["CODE_EXPIRED", "200", "Code expired or voided"],
            ["LINK_EXPIRED", "200", "Reset link expired or used"],
            ["UNAUTHENTICATED", "401", "Not signed in or session expired"],
            ["RATE_LIMITED", "429", "Rate limited; response includes retryAfter seconds"],
          ],
        ),
      ),
    ),
  ],
  "2026-12-04",
);

const authTest = page(
  "docs/qa/auth-test-plan.html",
  "auth",
  t("登录测试方案", "Sign-in test plan"),
  t("测试 · 2026-11-28 · 负责人 Cy", "QA · 2026-11-28 · Owner Cy"),
  t(
    "覆盖邮箱验证码、密码登录、限流、找回密码和会话，规定测试环境和发布前的退出标准。",
    "Covers email codes, password sign-in, rate limits, recovery and sessions, and sets the environments and exit criteria for release.",
  ),
  [
    sec(
      t("1. 范围", "1. Scope"),
      t(
        ul(
          "范围内：登录与会话、验证码触发、限流、找回密码、错误码与文案。",
          "范围外：GitHub 登录（v2.1）、桌面端会话互通（v2.1）、第三方服务商本身的可用性。",
        ),
        ul(
          "In scope: sign-in and session, captcha triggering, rate limits, recovery, error codes and copy.",
          "Out of scope: GitHub sign-in (v2.1), desktop session sharing (v2.1), the availability of third-party providers themselves.",
        ),
      ),
    ),
    sec(
      t("2. 用例", "2. Cases"),
      t(
        tb(
          ["编号", "用例", "优先级", "类型"],
          [
            ["A-01", "邮箱验证码登录成功并写入 ca_session", "P0", "E2E"],
            ["A-02", "验证码 10 分钟后过期，返回 CODE_EXPIRED", "P0", "集成"],
            ["A-03", "验证码错误 5 次后作废", "P0", "集成"],
            ["A-04", "连续 3 次密码错误后出现图形验证码", "P0", "E2E"],
            ["A-05", "验证码错误时不校验密码", "P0", "集成"],
            ["A-06", "重置链接 15 分钟过期", "P0", "集成"],
            ["A-07", "重置链接使用一次后失效", "P0", "集成"],
            ["A-08", "改密后其他设备会话被撤销", "P1", "集成"],
            ["A-09", "同邮箱 60 秒内重复发码返回 RATE_LIMITED", "P1", "集成"],
            ["A-10", "Redis 不可用时降级限流而不是放行", "P1", "故障注入"],
            ["A-11", "800 请求/秒下 P95 ≤ 400 ms", "P1", "压测"],
            ["A-12", "所有错误码有中英文文案", "P2", "单元"],
          ],
        ),
        tb(
          ["ID", "Case", "Priority", "Type"],
          [
            ["A-01", "Email code sign-in succeeds and sets ca_session", "P0", "E2E"],
            [
              "A-02",
              "A code expires after 10 minutes and returns CODE_EXPIRED",
              "P0",
              "Integration",
            ],
            ["A-03", "A code is voided after 5 wrong attempts", "P0", "Integration"],
            ["A-04", "Image captcha appears after 3 consecutive wrong passwords", "P0", "E2E"],
            ["A-05", "Password is not checked when the captcha is wrong", "P0", "Integration"],
            ["A-06", "A reset link expires after 15 minutes", "P0", "Integration"],
            ["A-07", "A reset link stops working after one use", "P0", "Integration"],
            [
              "A-08",
              "Other devices’ sessions are revoked after a password change",
              "P1",
              "Integration",
            ],
            ["A-09", "A second code request within 60 s returns RATE_LIMITED", "P1", "Integration"],
            [
              "A-10",
              "Redis outage degrades limits instead of allowing traffic",
              "P1",
              "Fault injection",
            ],
            ["A-11", "P95 ≤ 400 ms at 800 requests per second", "P1", "Load"],
            ["A-12", "Every error code has Chinese and English copy", "P2", "Unit"],
          ],
        ),
      ),
    ),
    sec(
      t("3. 环境", "3. Environments"),
      t(
        tb(
          ["环境", "用途", "数据", "Provider"],
          [
            ["local", "单测与集成测试", "内存 fallback", "假 provider"],
            ["staging", "E2E、故障注入、压测", "脱敏数据", "沙箱邮件 / 短信"],
          ],
        ),
        tb(
          ["Environment", "Purpose", "Data", "Providers"],
          [
            ["local", "Unit and integration tests", "In-memory fallback", "Fake providers"],
            ["staging", "E2E, fault injection, load", "Masked data", "Sandbox email / SMS"],
          ],
        ),
      ),
    ),
    sec(
      t("4. 退出标准", "4. Exit criteria"),
      t(
        ul(
          "P0 用例 100% 通过，P1 用例通过率不低于 95%，且无未关闭的严重缺陷。",
          "压测结果满足 PRD 中的耗时与错误率目标。",
          "staging 用真实流程走通一轮，邮件送达 30 秒内。",
        ),
        ul(
          "All P0 cases pass, P1 pass rate is at least 95%, and no severe defects remain open.",
          "Load results meet the latency and error-rate targets in the PRD.",
          "One full real-flow pass on staging with email delivered in 30 seconds.",
        ),
      ),
    ),
  ],
  "2026-12-05",
);

const captchaStd = md(
  ".work/standards/captcha.md",
  "captcha",
  t("验证码频道开发规范", "Captcha channel development standard"),
  t(
    `# 验证码频道开发规范

适用范围：账户中心 v2 的验证码频道（§packages/auth/src/captcha§），包含图形验证码与短信 / 邮件验证码。

## 目录结构

- §captcha/image/§：svg-captcha 生成与校验
- §captcha/code/§：短信、邮件验证码的生成、存储、校验
- §captcha/providers/§：短信与邮件 provider 适配，实现统一接口
- §captcha/policy.ts§：何时触发验证码、难度档位

## 接口约定

- §POST /api/captcha§ 返回 §{ ok, code, message, id, svg }§
- §POST /api/captcha/verify§ 返回 §{ ok, code, message }§
- 验证码 ID 一次性使用，校验后无论成败立即作废。

## 规则

1. 图形验证码在同一 IP + 账号连续失败 3 次后触发，由 §policy.ts§ 统一判断，调用方不得自行判断。
2. 图形验证码有效期 5 分钟，不区分大小写，排除易混字符（0/O、1/l/I）。
3. 短信验证码同一手机号 60 秒内只发一次，由 provider 抽象层执行，业务代码不得绕过。
4. 验证码只以哈希存入 Redis，日志中不得出现明文。
5. provider 失败时按主备顺序重试，每次尝试写日志，最多 2 次。

## 测试

- 验证码生成使用固定随机种子，测试可复现。
- provider 层全部用假实现，覆盖超时、拒绝、重复发送三种情形。
- 策略函数有表驱动测试，覆盖 0、2、3、10 次失败。

## 评审清单

- [ ] 没有绕过 §policy.ts§ 的触发逻辑
- [ ] 限流走 provider 层
- [ ] 日志无明文验证码
- [ ] 失败路径有中英文文案

## 完成定义

测试通过、评审清单勾选、策略变更已同步到 §docs/design/captcha-strategy.html§。
`,
    `# Captcha channel development standard

Applies to the Captcha channel of Account Center v2 (§packages/auth/src/captcha§): image captchas and SMS / email codes.

## Directory layout

- §captcha/image/§: svg-captcha generation and verification
- §captcha/code/§: SMS and email code generation, storage, verification
- §captcha/providers/§: SMS and email provider adapters behind one interface
- §captcha/policy.ts§: when to trigger a captcha, difficulty levels

## API conventions

- §POST /api/captcha§ returns §{ ok, code, message, id, svg }§
- §POST /api/captcha/verify§ returns §{ ok, code, message }§
- A captcha ID is single use and is voided after verification, pass or fail.

## Rules

1. The image captcha is triggered after 3 consecutive failures for the same IP + account. §policy.ts§ decides; callers must not decide themselves.
2. An image captcha is valid for 5 minutes, case-insensitive, and excludes confusable characters (0/O, 1/l/I).
3. SMS codes are limited to one per phone number per 60 seconds, enforced by the provider layer; business code must not bypass it.
4. Codes are stored in Redis as hashes only; plaintext codes never appear in logs.
5. On provider failure, retry in primary-then-backup order, log every attempt, at most 2 attempts.

## Testing

- Captcha generation uses a fixed random seed so tests are reproducible.
- The provider layer is fully faked and covers timeout, rejection and duplicate send.
- The policy function has table-driven tests for 0, 2, 3 and 10 failures.

## Review checklist

- [ ] No trigger logic bypasses §policy.ts§
- [ ] Rate limiting goes through the provider layer
- [ ] No plaintext code in logs
- [ ] Failure paths have Chinese and English copy

## Definition of done

Tests pass, checklist ticked, and any policy change synced to §docs/design/captcha-strategy.html§.
`,
  ),
);

const captchaStrategy = page(
  "docs/design/captcha-strategy.html",
  "captcha",
  t("验证码策略", "Captcha strategy"),
  t("设计 · 2026-11-12 · 负责人 Cy", "Design · 2026-11-12 · Owner Cy"),
  t(
    "规定何时展示验证码、难度如何分档、provider 如何降级，以及用哪些指标判断策略是否有效。",
    "Defines when a captcha is shown, how difficulty is tiered, how providers fall back, and which metrics tell us whether the policy works.",
  ),
  [
    sec(
      t("1. 何时展示", "1. When to show"),
      t(
        `${fl("登录请求", "读取失败计数 / 风险分", "计数 ≥ 3 或风险分 ≥ 60", "展示图形验证码")}${tb(
          ["信号", "条件", "动作"],
          [
            ["IP + 账号连续失败", "≥ 3 次（15 分钟）", "图形验证码"],
            ["同 IP 多账号尝试", "10 分钟内 ≥ 5 个账号", "图形验证码"],
            ["短信请求", "任意", "先通过图形验证码，再发短信"],
            ["可信设备且近期成功登录", "30 天内", "不展示"],
          ],
        )}`,
        `${fl("Sign-in request", "Read failure count / risk score", "Count ≥ 3 or risk score ≥ 60", "Show image captcha")}${tb(
          ["Signal", "Condition", "Action"],
          [
            ["Consecutive failures per IP + account", "≥ 3 in 15 minutes", "Image captcha"],
            ["One IP trying many accounts", "≥ 5 accounts in 10 minutes", "Image captcha"],
            ["SMS request", "Any", "Pass image captcha first, then send SMS"],
            ["Trusted device with a recent successful sign-in", "Within 30 days", "Do not show"],
          ],
        )}`,
      ),
    ),
    sec(
      t("2. 难度档位", "2. Difficulty levels"),
      t(
        tb(
          ["档位", "字符数", "干扰线", "触发条件", "预期通过率"],
          [
            ["L1 标准", "4", "2", "首次触发", "≥ 92%"],
            ["L2 加强", "5", "4", "再失败 2 次", "≥ 85%"],
            ["L3 严格", "6", "6 + 噪点", "同 IP 异常高频", "≥ 75%"],
          ],
        ),
        tb(
          ["Level", "Characters", "Noise lines", "Trigger", "Expected pass rate"],
          [
            ["L1 Standard", "4", "2", "First trigger", "≥ 92%"],
            ["L2 Raised", "5", "4", "2 more failures", "≥ 85%"],
            ["L3 Strict", "6", "6 + speckles", "Abnormally frequent IP", "≥ 75%"],
          ],
        ),
      ),
    ),
    sec(
      t("3. Provider 降级", "3. Provider fallback"),
      t(
        `${fl("主 provider", "超时 3 秒或拒绝", "备用 provider", "仍失败：返回 PROVIDER_DOWN")}${ul("短信与邮件各有主备两家，切换后 10 分钟内保持备用，之后探测主 provider 恢复。", "切换事件写入审计日志并告警，30 分钟内未恢复转人工处理。", "60 秒限流在 provider 抽象层统一执行，切换不会重置计数。")}`,
        `${fl("Primary provider", "3-second timeout or rejection", "Backup provider", "Still failing: return PROVIDER_DOWN")}${ul("SMS and email each have a primary and a backup; after a switch we stay on the backup for 10 minutes, then probe the primary.", "Switches are written to the audit log and alerted; unresolved after 30 minutes escalates to a human.", "The 60-second limit is enforced in the provider layer, so a switch does not reset counters.")}`,
      ),
    ),
    sec(
      t("4. 指标", "4. Metrics"),
      t(
        `${kpis(["≥ 90%", "图形验证码一次通过率"], ["≤ 8%", "展示后放弃率"], ["≥ 98%", "验证码 30 秒送达率"], ["−60%", "暴力尝试成功数"])}${tb(
          ["指标", "告警", "处理"],
          [
            ["一次通过率 < 85%", "持续 1 小时", "降低难度并复查字体与干扰"],
            ["放弃率 > 12%", "持续 1 天", "回退到上一档并评估触发条件"],
            ["送达率 < 95%", "持续 10 分钟", "切换备用 provider"],
          ],
        )}`,
        `${kpis(["≥ 90%", "Image captcha first-try pass rate"], ["≤ 8%", "Abandonment after display"], ["≥ 98%", "30-second code delivery"], ["−60%", "Successful brute-force attempts"])}${tb(
          ["Metric", "Alert", "Response"],
          [
            [
              "First-try pass rate < 85%",
              "For 1 hour",
              "Lower difficulty and review fonts and noise",
            ],
            ["Abandonment > 12%", "For 1 day", "Roll back one level and review trigger conditions"],
            ["Delivery < 95%", "For 10 minutes", "Switch to the backup provider"],
          ],
        )}`,
      ),
    ),
  ],
  "2026-12-06",
);

export const PROJECT_AUTH_DOCS: readonly SeedDocument[] = [
  prd,
  system,
  competitors,
  roadmap,
  adr,
  authStd,
  authFlow,
  authApi,
  authTest,
  captchaStd,
  captchaStrategy,
];
