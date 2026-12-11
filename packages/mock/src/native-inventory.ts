import type {
  McpDefinition,
  McpToolSummary,
  NativeSkillItem,
  RuntimeMcpDiscovery,
} from "@align/contracts";

/**
 * What the CLIs the user already has installed would report: the Skills and MCP
 * servers a runtime brings by itself. Shapes follow the real Host's native
 * discovery; the texts follow the project's language.
 */
export type Lang = "zh" | "en";
type Text = Readonly<Record<Lang, string>>;
const text = (zh: string, en: string): Text => ({ zh, en });

interface NativeSkill {
  readonly key: string;
  readonly description: Text;
  readonly steps: Readonly<Record<Lang, readonly string[]>>;
}

const SKILLS: Readonly<Record<string, readonly NativeSkill[]>> = {
  claude: [
    {
      key: "code-review",
      description: text(
        "审查当前改动：先读 diff，再按正确性、回归风险、测试缺口三项给出结论。",
        "Review the current change: read the diff, then report on correctness, regression risk and test gaps.",
      ),
      steps: {
        zh: [
          "读 `git diff`，列出被改动的模块。",
          "逐项检查边界条件与错误路径。",
          "只报告有把握的问题。",
        ],
        en: [
          "Read `git diff` and list the touched modules.",
          "Check edge cases and error paths one by one.",
          "Report only problems you are sure about.",
        ],
      },
    },
    {
      key: "frontend-design",
      description: text(
        "做界面改动前先对齐现有组件与设计令牌，再动手。",
        "Align with existing components and design tokens before changing any UI.",
      ),
      steps: {
        zh: [
          "先找现有组件，能复用就不新建。",
          "颜色与间距只用设计令牌。",
          "改完在浅色与深色下各看一遍。",
        ],
        en: [
          "Look for an existing component first; reuse before creating.",
          "Use design tokens only for colour and spacing.",
          "Check the result in both light and dark themes.",
        ],
      },
    },
    {
      key: "pdf",
      description: text(
        "读取 PDF 的文字与表格，并按页给出摘要。",
        "Read text and tables from a PDF and summarise it page by page.",
      ),
      steps: {
        zh: ["先确认页数与是否可复制文字。", "按页提取，保留表格结构。", "摘要里标注页码。"],
        en: [
          "Confirm the page count and whether text is selectable.",
          "Extract page by page and keep table structure.",
          "Mark page numbers in the summary.",
        ],
      },
    },
  ],
  codex: [
    {
      key: "repo-onboarding",
      description: text(
        "接手陌生仓库时，先读入口文件与构建脚本，再给出模块地图。",
        "When picking up an unfamiliar repository, read entry points and build scripts, then draw a module map.",
      ),
      steps: {
        zh: ["读 README 与根目录脚本。", "找出入口与测试命令。", "输出一页模块地图。"],
        en: [
          "Read the README and the root scripts.",
          "Find the entry points and the test command.",
          "Produce a one-page module map.",
        ],
      },
    },
    {
      key: "test-triage",
      description: text(
        "测试失败时先判断是代码问题、用例问题还是环境问题。",
        "When a test fails, decide first whether it is a code, test or environment problem.",
      ),
      steps: {
        zh: ["重跑一次确认是否稳定复现。", "对比最近一次通过的提交。", "给出最小修复建议。"],
        en: [
          "Re-run once to see whether it reproduces.",
          "Compare with the last passing commit.",
          "Suggest the smallest fix.",
        ],
      },
    },
  ],
  other: [
    {
      key: "commit-message",
      description: text(
        "按改动内容写简洁的提交说明，一行标题加必要的正文。",
        "Write a concise commit message: one title line plus a body only when needed.",
      ),
      steps: {
        zh: ["看暂存的 diff。", "标题说明做了什么，不超过 50 字。", "正文只写原因。"],
        en: [
          "Look at the staged diff.",
          "Title says what changed, under 50 characters.",
          "Body explains why, nothing more.",
        ],
      },
    },
    {
      key: "dependency-audit",
      description: text(
        "检查依赖的过期与已知漏洞，并按风险排序。",
        "Check dependencies for age and known vulnerabilities, ranked by risk.",
      ),
      steps: {
        zh: ["列出直接依赖与版本。", "标出有安全公告的包。", "按风险给出升级顺序。"],
        en: [
          "List direct dependencies and versions.",
          "Flag packages with security advisories.",
          "Give an upgrade order by risk.",
        ],
      },
    },
  ],
};

const providerOf = (runtimeId: string): string =>
  runtimeId.replace(/^(?:acp:|oneshot:)/, "").replace("claude-code", "claude");
const skillSet = (runtimeId: string): readonly NativeSkill[] =>
  SKILLS[providerOf(runtimeId)] ?? SKILLS.other!;
export const nativeSkillRoot = (runtimeId: string): string =>
  ({ claude: "~/.claude/skills", codex: "~/.codex/skills" })[providerOf(runtimeId)] ??
  `~/.config/${providerOf(runtimeId)}/skills`;

export const nativeInventoryId = (runtimeId: string): string => `native-${runtimeId}`;
export const nativeScopeId = (runtimeId: string): string => `scope-${runtimeId}`;

export function skillMarkdown(skill: NativeSkill, lang: Lang): string {
  return [
    "---",
    `name: ${skill.key}`,
    `description: ${JSON.stringify(skill.description[lang])}`,
    "---",
    "",
    `# ${skill.key}`,
    "",
    ...skill.steps[lang].map((step, index) => `${index + 1}. ${step}`),
    "",
  ].join("\n");
}

export function nativeSkillItems(runtimeId: string, lang: Lang): NativeSkillItem[] {
  return skillSet(runtimeId).map((skill) => ({
    id: `${runtimeId}:${skill.key}`,
    ref: {
      runtimeId,
      scopeId: nativeScopeId(runtimeId),
      root: "provider",
      key: skill.key,
      name: skill.key,
    },
    name: skill.key,
    description: skill.description[lang],
    path: `${nativeSkillRoot(runtimeId)}/${skill.key}`,
    revision: `r-${skill.key}`,
    fileCount: 1,
    canDisable: false,
  }));
}

/** SKILL.md for one discovered item, or undefined when the item is unknown. */
export function nativeSkillFiles(
  runtimeId: string,
  itemId: string,
  lang: Lang,
): Map<string, string> | undefined {
  const skill = skillSet(runtimeId).find((entry) => `${runtimeId}:${entry.key}` === itemId);
  return skill ? new Map([["SKILL.md", skillMarkdown(skill, lang)]]) : undefined;
}

type McpEntry = RuntimeMcpDiscovery["items"][number];
const NATIVE_MCP: Readonly<Record<string, readonly McpEntry[]>> = {
  claude: [
    {
      id: "native:github",
      name: "github",
      sourceLabel: "~/.claude.json",
      transport: "http",
      enabled: true,
    },
    {
      id: "native:filesystem",
      name: "filesystem",
      sourceLabel: "~/.claude.json",
      transport: "stdio",
      enabled: true,
    },
  ],
  codex: [
    {
      id: "native:context7",
      name: "context7",
      sourceLabel: "~/.codex/config.toml",
      transport: "stdio",
      enabled: true,
    },
    {
      id: "native:openaiDeveloperDocs",
      name: "openaiDeveloperDocs",
      sourceLabel: "~/.codex/config.toml",
      transport: "http",
      enabled: true,
    },
  ],
  opencode: [
    {
      id: "native:context7",
      name: "context7",
      sourceLabel: "opencode.json",
      transport: "stdio",
      enabled: true,
    },
  ],
  cursor: [
    {
      id: "native:github",
      name: "github",
      sourceLabel: "~/.cursor/mcp.json",
      transport: "http",
      enabled: true,
    },
  ],
};

export const nativeMcpEntries = (runtimeId: string): readonly McpEntry[] =>
  NATIVE_MCP[providerOf(runtimeId)] ?? [];
/** The providers whose native servers can be switched off per run, as in the real Host. */
export const supportsNativeExclusion = (runtimeId: string): boolean =>
  !runtimeId.startsWith("oneshot:") &&
  ["claude", "codex", "cursor", "opencode"].includes(providerOf(runtimeId));

export interface DemoMcpServer {
  readonly name: string;
  readonly enabled: boolean;
  readonly definition: McpDefinition;
}
/** The workspace's own MCP servers for the account-centre demo project. */
export const demoMcpServers: readonly DemoMcpServer[] = [
  {
    name: "postgres-readonly",
    enabled: true,
    definition: {
      transport: "stdio",
      command: "uvx",
      args: ["postgres-mcp", "--access-mode=restricted"],
      env: { DATABASE_URI: "ACCOUNT_DB_READONLY_URL" },
    },
  },
  {
    name: "playwright",
    enabled: true,
    definition: {
      transport: "stdio",
      command: "npx",
      args: ["-y", "@playwright/mcp@latest", "--headless"],
      env: {},
    },
  },
  {
    name: "account-docs",
    enabled: true,
    definition: {
      transport: "http",
      url: "https://docs.account-centre.internal/mcp",
      headers: { Authorization: "ACCOUNT_DOCS_TOKEN" },
    },
  },
];

const digest = (value: string): string => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").repeat(8);
};
const tool = (
  name: string,
  description: Text,
  params: readonly string[],
  lang: Lang,
): McpToolSummary => {
  const inputSchema = {
    type: "object",
    properties: Object.fromEntries(params.map((param) => [param, { type: "string" }])),
    required: params.slice(0, 1),
  };
  return {
    name,
    description: description[lang],
    inputSchema,
    schemaDigest: digest(name + JSON.stringify(inputSchema)),
  };
};

/** A plausible `tools/list` answer for a server, by name. */
export function mcpToolList(name: string, lang: Lang): McpToolSummary[] {
  switch (name) {
    case "postgres-readonly":
      return [
        tool("query", text("执行只读 SQL 查询", "Run a read-only SQL query"), ["sql"], lang),
        tool(
          "list_tables",
          text("列出数据库中的表", "List the tables in the database"),
          ["schema"],
          lang,
        ),
        tool(
          "describe_table",
          text("查看表结构与索引", "Show a table's columns and indexes"),
          ["table"],
          lang,
        ),
      ];
    case "playwright":
      return [
        tool("browser_navigate", text("打开一个网址", "Open a URL"), ["url"], lang),
        tool(
          "browser_snapshot",
          text("读取当前页面的可访问性快照", "Read an accessibility snapshot of the page"),
          [],
          lang,
        ),
        tool(
          "browser_click",
          text("点击页面上的元素", "Click an element on the page"),
          ["element"],
          lang,
        ),
        tool(
          "browser_take_screenshot",
          text("截取当前页面", "Take a screenshot of the page"),
          [],
          lang,
        ),
      ];
    case "account-docs":
      return [
        tool(
          "search_docs",
          text("在账号中心文档里搜索", "Search the account-centre docs"),
          ["query"],
          lang,
        ),
        tool(
          "get_page",
          text("读取一页文档的全文", "Read a documentation page in full"),
          ["path"],
          lang,
        ),
      ];
    case "github":
      return [
        tool(
          "search_issues",
          text("搜索议题与拉取请求", "Search issues and pull requests"),
          ["query"],
          lang,
        ),
        tool(
          "get_pull_request",
          text("读取拉取请求的详情与评论", "Read a pull request and its comments"),
          ["number"],
          lang,
        ),
      ];
    case "filesystem":
      return [
        tool("read_file", text("读取一个文件", "Read a file"), ["path"], lang),
        tool("list_directory", text("列出目录内容", "List a directory"), ["path"], lang),
      ];
    default:
      return [
        tool("search", text("搜索文档", "Search the documentation"), ["query"], lang),
        tool("fetch", text("读取一页文档", "Fetch a documentation page"), ["id"], lang),
      ];
  }
}

const slug = (value: string): string =>
  decodeURIComponent(value)
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .replace(/[-_+]+/g, " ")
    .trim();

/** Title and readable sections for a web page the demo "imports". */
export function webExcerpt(url: URL, lang: Lang): { title: string; body: string } {
  const last = slug(url.pathname.split("/").filter(Boolean).at(-1) ?? "");
  const host = url.hostname.replace(/^www\./, "");
  const title = last ? last.replace(/^./, (c) => c.toUpperCase()) : host;
  const body =
    lang === "en"
      ? [
          "## Overview",
          "",
          `This page from ${host} describes ${title.toLowerCase()} and how it fits into the rest of the product.`,
          "",
          "## Key points",
          "",
          "- The main flow is described step by step, with the expected result of each step.",
          "- Limits and error cases are listed next to the steps they affect.",
          "- Related pages are linked at the end.",
          "",
        ].join("\n")
      : [
          "## 概览",
          "",
          `${host} 上的这一页介绍了「${title}」，以及它在整个产品里的位置。`,
          "",
          "## 要点",
          "",
          "- 主流程按步骤说明，每一步都写明预期结果。",
          "- 限制与错误情形紧跟在对应步骤之后。",
          "- 相关页面列在文末。",
          "",
        ].join("\n");
  return { title, body };
}

/** Page-by-page text for an imported PDF. */
export function pdfExcerpt(title: string, pageCount: number, lang: Lang): string {
  const pages = Math.min(pageCount, 3);
  const parts: string[] = [];
  for (let page = 1; page <= pages; page += 1)
    parts.push(
      lang === "en"
        ? `## Page ${page}\n\n${page === 1 ? `${title}: purpose, scope and terms used in this document.` : "Requirements and the open questions that remain for this part."}\n`
        : `## 第 ${page} 页\n\n${page === 1 ? `${title}：本文的目的、范围与用到的术语。` : "这一部分的要求，以及仍待确定的问题。"}\n`,
    );
  if (pageCount > pages)
    parts.push(
      lang === "en"
        ? `…and ${pageCount - pages} more pages.\n`
        : `……其余 ${pageCount - pages} 页略。\n`,
    );
  return parts.join("\n");
}
