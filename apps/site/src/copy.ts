export type Lang = "zh" | "en";

/** The public repository. One place, so the site never links two different repos. */
export const GITHUB_REPO = "kevinflynn0503/align";
/** The DMG of the latest published release; its file name carries no version (electron-builder.yml). */
export const MAC_DOWNLOAD = `https://github.com/${GITHUB_REPO}/releases/latest/download/Align-mac-arm64.dmg`;

/** Where the docs site (apps/docs) is served. */
export const DOCS_URL = "./docs/";

export interface Point {
  readonly title: string;
  readonly body: string;
}

export interface Feature extends Point {
  readonly id: string;
  readonly steps: readonly string[];
  readonly diagram: "context" | "board" | "plugins" | "agents";
}

export interface CompareRow {
  readonly label: string;
  readonly cells: readonly [string, string, string];
}

export interface SkillCard {
  readonly id: string;
  readonly name: string;
  readonly body: string;
}

export interface McpCall {
  readonly tool: string;
  readonly arg: string;
  readonly result: string;
}

export interface PluginCopy {
  readonly ask: string;
  readonly appTitle: string;
  readonly appRows: readonly string[];
  readonly pinTo: string;
  readonly dshLabel: string;
  readonly dshNote: string;
}

export interface Integration {
  readonly id: string;
  readonly name: string;
  readonly proto: string;
}

export type WorkState = "ready" | "run" | "wait" | "review" | "done";

export interface WorkItem {
  readonly t?: "feature" | "bug";
  readonly title: string;
  readonly p?: 0 | 1 | 2;
  readonly s: WorkState;
  readonly who: readonly string[];
  readonly cycle?: boolean;
  readonly sub?: readonly WorkItem[];
}

export interface WorkProject {
  readonly name: string;
  readonly lead: string;
  readonly channels: readonly {
    readonly name: string;
    readonly owner: string;
    readonly items: readonly WorkItem[];
  }[];
}

export interface WorkTreeCopy {
  readonly front: { readonly name: string; readonly caption: string };
  readonly labels: { readonly lead: string; readonly owner: string };
  readonly types: Record<"feature" | "bug", string>;
  readonly states: Record<WorkState, string>;
  readonly projects: readonly WorkProject[];
}

export interface HowCopy {
  readonly ctx: {
    readonly label: string;
    readonly composerLabel: string;
    readonly groups: readonly {
      readonly label: string;
      readonly items: readonly { readonly t: string; readonly m?: string }[];
    }[];
    readonly prompt: string;
    readonly refs: readonly string[];
    readonly image: string;
    readonly send: string;
  };
  readonly queue: {
    readonly title: string;
    readonly waiting: string;
    readonly resumed: string;
    readonly agents: readonly {
      readonly who: string;
      readonly name: string;
      readonly task: string;
    }[];
    readonly items: readonly {
      readonly kind: string;
      readonly title: string;
      readonly action: string;
    }[];
  };
  readonly app: {
    readonly ask: string;
    readonly reply: string;
    readonly channel: string;
    readonly tabs: readonly string[];
    readonly app: string;
    readonly rows: readonly string[];
    readonly dsh: string;
  };
  readonly cli: {
    readonly label: string;
    readonly rows: readonly {
      readonly id: string;
      readonly name: string;
      readonly ver: string;
      readonly s: "ok" | "login" | "missing";
    }[];
    readonly states: Record<"ok" | "login" | "missing", string>;
    readonly hints: Record<"login" | "missing", string>;
    readonly model: string;
    readonly perm: string;
    readonly assign: string;
  };
}

export interface FaqItem {
  readonly q: string;
  readonly a: string;
}

export interface DiagramCopy {
  readonly context: {
    readonly groups: readonly { readonly label: string; readonly items: readonly string[] }[];
    readonly docTitle: string;
    readonly meta: string;
    readonly lines: readonly string[];
    readonly quoteLine: number;
    readonly quote: string;
    readonly note: string;
    readonly noteBy: string;
    readonly toTask: string;
    readonly cards: {
      readonly doc: string;
      readonly html: string;
      readonly image: string;
      readonly decision: string;
      readonly decisionText: string;
    };
  };
  readonly board: {
    readonly agents: readonly { readonly name: string; readonly cli: string }[];
    readonly idle: string;
    readonly busy: string;
    readonly wait: string;
    readonly queueTitle: string;
    readonly queue: readonly {
      readonly kind: string;
      readonly title: string;
      readonly action: string;
    }[];
  };
  readonly files: {
    readonly repoNote: string;
    readonly homeNote: string;
    readonly repo: readonly (readonly [string, string])[];
    readonly home: readonly (readonly [string, string])[];
  };
}

export interface Copy {
  readonly lang: Lang;
  readonly title: string;
  readonly description: string;
  readonly githubRepo: string;
  readonly nav: {
    readonly why: string;
    readonly plugins: string;
    readonly integrations: string;
    readonly docs: string;
    readonly features: string;
    readonly builtin: string;
    readonly local: string;
    readonly download: string;
    readonly switchLabel: string;
    readonly menu: string;
    readonly starLabel: string;
  };
  readonly hero: {
    readonly kicker: string;
    readonly titleLine1: string;
    readonly titleLine2: string;
    readonly sub: string;
    readonly primaryCta: string;
    readonly sourceCta: string;
  };
  readonly workTree: WorkTreeCopy;
  readonly how: HowCopy;
  readonly tiers: {
    readonly tag: string;
    readonly title: string;
    readonly items: readonly Point[];
  };
  readonly why: {
    readonly tag: string;
    readonly title: string;
    readonly items: readonly Point[];
    readonly compareCols: readonly [string, string, string];
    readonly compare: readonly CompareRow[];
    readonly compareNote: string;
  };
  readonly features: {
    readonly tag: string;
    readonly title: string;
    readonly items: readonly Feature[];
  };
  readonly plugins: {
    readonly tag: string;
    readonly title: string;
    readonly points: readonly string[];
    readonly art: PluginCopy;
  };
  readonly integrations: {
    readonly tag: string;
    readonly title: string;
    readonly agents: readonly Integration[];
    readonly localLabel: string;
    readonly extras: readonly { readonly title: string; readonly body: string }[];
  };
  readonly builtin: {
    readonly tag: string;
    readonly title: string;
    readonly skills: readonly SkillCard[];
    readonly mcpLabel: string;
    readonly mcpAgent: string;
    readonly calls: readonly McpCall[];
  };
  readonly dia: DiagramCopy;
  readonly local: {
    readonly tag: string;
    readonly title: string;
    readonly cmdLabel: string;
    readonly cmd: string;
    readonly copy: string;
    readonly copied: string;
  };
  readonly faq: {
    readonly tag: string;
    readonly title: string;
    readonly items: readonly FaqItem[];
  };
  readonly closing: {
    readonly title: string;
    readonly primaryCta: string;
    readonly secondaryCta: string;
  };
  readonly footer: {
    readonly summary: string;
    readonly attribution: string;
    readonly cols: readonly {
      readonly heading: string;
      readonly links: readonly { readonly label: string; readonly href: string }[];
    }[];
  };
}

const GH = `https://github.com/${GITHUB_REPO}`;

export const copy: Record<Lang, Copy> = {
  zh: {
    lang: "zh",
    title: "Align — 面向 AI Agent 协作的开源项目看板",
    description:
      "Align 是开源、本地运行的项目看板。它以频道和工作树组织项目，调度本机已安装的 Claude Code、Codex 等 Agent 并行执行任务。",
    githubRepo: GITHUB_REPO,
    nav: {
      why: "对比",
      plugins: "插件",
      integrations: "接入",
      docs: "文档",
      features: "功能",
      builtin: "内置能力",
      local: "开源",
      download: "下载",
      switchLabel: "English",
      menu: "主导航",
      starLabel: "Star",
    },
    hero: {
      kicker: "开源 · 本地运行 · 无需账号",
      titleLine1: "以工作树组织项目，",
      titleLine2: "让上下文始终可见。",
      sub: "在同一棵工作树上组织多个 AI Agent 并行执行任务，关键决策由你确认。",
      primaryCta: "下载 macOS 版（Apple 芯片）",
      sourceCta: "查看源码",
    },
    workTree: {
      front: { name: "前台 Agent", caption: "接收所有消息，并分发到各项目" },
      labels: { lead: "项目总管", owner: "频道负责人" },
      types: { feature: "需求", bug: "缺陷" },
      states: {
        ready: "待派发",
        run: "进行中",
        wait: "等你处理",
        review: "待审查",
        done: "已完成",
      },
      projects: [
        {
          name: "我的应用",
          lead: "ada",
          channels: [
            {
              name: "深色模式",
              owner: "bob",
              items: [
                {
                  title: "主题与配色",
                  p: 1,
                  s: "run",
                  who: ["bob", "cy"],
                  sub: [
                    { title: "主题变量", s: "done", who: ["bob"] },
                    { title: "图表配色", s: "run", who: ["cy"], cycle: true },
                  ],
                },
                { title: "启动时闪白", p: 0, s: "run", who: ["bob"], cycle: true },
              ],
            },
            {
              name: "登录",
              owner: "cy",
              items: [{ title: "GitHub 登录", p: 1, s: "wait", who: ["cy"] }],
            },
          ],
        },
        {
          name: "官网",
          lead: "cy",
          channels: [
            {
              name: "首页",
              owner: "ada",
              items: [
                { title: "首屏改版", p: 1, s: "run", who: ["ada", "bob"], cycle: true },
                { title: "价格页", p: 2, s: "ready", who: [] },
              ],
            },
          ],
        },
        {
          name: "数据平台",
          lead: "bob",
          channels: [
            {
              name: "报表",
              owner: "cy",
              items: [{ title: "周报导出", p: 2, s: "review", who: ["cy"], cycle: true }],
            },
          ],
        },
      ],
    },
    how: {
      ctx: {
        label: "上下文 · # 深色模式",
        composerLabel: "新建任务",
        groups: [
          {
            label: "已定",
            items: [
              { t: "深色模式 · 设计", m: "12-06 核对" },
              { t: "决策记录", m: "12-05 核对" },
              { t: "配色规范" },
            ],
          },
          { label: "草稿", items: [{ t: "跟随系统方案" }] },
          { label: "归档", items: [{ t: "旧主题方案" }] },
        ],
        prompt: "实现设置开关，默认跟随系统，参考",
        refs: ["@深色模式 · 设计", "@决策记录"],
        image: "夜间截图.png",
        send: "派发给 Ada · Claude Code",
      },
      queue: {
        title: "待我处理",
        waiting: "等待确认",
        resumed: "继续执行",
        agents: [
          { who: "bob", name: "Bob", task: "启动时闪白" },
          { who: "cy", name: "Cy", task: "重置链接过期" },
          { who: "ada", name: "Ada", task: "设置开关" },
        ],
        items: [
          { kind: "权限", title: "Bob 请求写入 .env.example", action: "允许" },
          { kind: "问题", title: "Cy：过期时间用 15 分钟吗？", action: "答复" },
          { kind: "合并", title: "Ada：设置开关 → main", action: "合并" },
        ],
      },
      app: {
        ask: "做一个发版检查表",
        reply: "已生成「发版检查表」，并固定到 # 深色模式",
        channel: "深色模式",
        tabs: ["工作树", "上下文", "黑板报"],
        app: "发版检查表",
        rows: ["测试通过", "更新日志", "打包签名"],
        dsh: "导入 DeepSeek Harness 插件",
      },
      cli: {
        label: "已检测到的 CLI",
        rows: [
          { id: "claude", name: "Claude Code", ver: "2.1.220", s: "ok" },
          { id: "codex", name: "Codex", ver: "0.153.1", s: "ok" },
          { id: "cursor", name: "Cursor Agent", ver: "—", s: "missing" },
        ],
        states: { ok: "可用", login: "需要登录", missing: "未安装" },
        hints: { login: "查看登录命令", missing: "查看安装命令" },
        model: "默认模型",
        perm: "写前询问",
        assign: "Bob · Codex 已分配给 # 深色模式",
      },
    },
    tiers: {
      tag: "工作树",
      title: "用工作树管理多个项目",
      items: [
        { title: "项目", body: "由项目总管跟进整体进度。" },
        { title: "频道", body: "由频道负责人长期负责。" },
        { title: "事项", body: "标注优先级与状态，分配给 Agent。" },
        { title: "子任务", body: "由多个 Agent 并行推进。" },
      ],
    },
    why: {
      tag: "对比",
      title: "Align 与其他工具的区别",
      items: [
        { title: "以结构为中心", body: "默认视图为频道与工作树，而非会话列表。" },
        { title: "数据保存在仓库", body: "项目数据以纯文本形式保存在 .work/ 目录。" },
        { title: "任务隔离执行", body: "每个任务在独立的 Git 分支中运行。" },
        { title: "统一的待办入口", body: "需要确认的事项集中显示在「待我处理」。" },
      ],
      compareCols: ["Align", "Issue 看板类工具", "单 Agent 客户端"],
      compare: [
        { label: "主视图", cells: ["频道与工作树", "Issue 看板", "会话列表"] },
        { label: "运行", cells: ["本机，无需账号", "服务端", "本机"] },
        { label: "数据", cells: [".work/ 纯文本", "数据库", "会话记录"] },
        { label: "多 Agent", cells: ["拆解 · 分支 · 检查", "分配 Issue", "单会话"] },
        { label: "待处理", cells: ["一个队列", "分散", "分散"] },
      ],
      compareNote: "对比依据各产品截至 2026 年 12 月的公开文档。",
    },
    features: {
      tag: "功能",
      title: "核心功能",
      items: [
        {
          id: "context",
          title: "上下文管理",
          body: "文档与决策挂在频道下，创建任务时用 @ 引用。",
          steps: [
            "在频道的「上下文」中登记和查看文档",
            "创建任务时输入 @ 引用文档，或直接粘贴截图",
            "Agent 执行任务时读取这些上下文",
          ],
          diagram: "context",
        },
        {
          id: "board",
          title: "待我处理",
          body: "权限请求、问题和待合并的改动集中在一处处理。",
          steps: [
            "Agent 需要确认时，事项进入「待我处理」",
            "在列表中直接允许、答复或合并",
            "处理后 Agent 继续执行，事项自动移除",
          ],
          diagram: "board",
        },
        {
          id: "plugins",
          title: "个人应用与插件",
          body: "在对话中生成小工具并固定到频道，也可导入 DeepSeek Harness 插件。",
          steps: [
            "在对话中描述需要的工具",
            "生成后以 200ms 热更新预览和修改",
            "固定到频道顶栏，作为频道的一个标签使用",
          ],
          diagram: "plugins",
        },
        {
          id: "agents",
          title: "本机 Agent",
          body: "自动检测本机已登录的 CLI，直接分配给项目或频道。",
          steps: [
            "启动时自动检测已安装的 11 款 CLI",
            "选择模型与权限，分配给项目或频道",
            "未安装或未登录时提供安装与登录命令",
          ],
          diagram: "agents",
        },
      ],
    },
    plugins: {
      tag: "插件",
      title: "个人应用与插件",
      points: ["一句话生成，200ms 热更新", "固定到任意频道", "导入 DeepSeek Harness 插件"],
      art: {
        ask: "做一个发版检查表",
        appTitle: "发版检查表",
        appRows: ["测试通过", "更新日志", "打包签名"],
        pinTo: "深色模式",
        dshLabel: "my-dsh-plugin/",
        dshNote: "导入 DSH 插件",
      },
    },
    integrations: {
      tag: "接入",
      title: "支持的 Agent",
      localLabel: "这台电脑上",
      agents: [
        { id: "claude", name: "Claude Code", proto: "stream-json" },
        { id: "codex", name: "Codex", proto: "app-server" },
        { id: "cursor", name: "Cursor Agent", proto: "ACP" },
        { id: "opencode", name: "OpenCode", proto: "ACP" },
        { id: "copilot", name: "GitHub Copilot", proto: "ACP" },
        { id: "kimi", name: "Kimi Code", proto: "ACP" },
        { id: "hermes", name: "Hermes Agent", proto: "ACP" },
        { id: "kiro", name: "Kiro", proto: "原生" },
        { id: "dsh", name: "DeepSeek Harness", proto: "原生" },
        { id: "antigravity", name: "Antigravity", proto: "原生" },
        { id: "pi", name: "Pi", proto: "单次" },
      ],
      extras: [
        { title: "MCP", body: "继承 CLI 已配置的 MCP 服务器，并内置 align MCP。" },
        { title: "技能", body: "保留 CLI 原有技能，并注入 6 个协作技能。" },
        { title: "插件", body: "支持导入前端类 DeepSeek Harness 插件，也支持自行开发。" },
      ],
    },
    builtin: {
      tag: "内置能力",
      title: "内置技能与 align MCP",
      skills: [
        { id: "align-core", name: "协作核心", body: "所有 Agent 共用的协议" },
        { id: "align-coordinator", name: "协调者", body: "拆解、派发、验收" },
        { id: "align-channel-worker", name: "执行者", body: "独立分支里实现与自测" },
        { id: "align-adversarial-reviewer", name: "审查", body: "按验收条件审查改动" },
        { id: "align-context-curator", name: "上下文", body: "整理决策与全局记忆" },
        { id: "align-app-creator", name: "应用创建", body: "对话做出个人小工具" },
      ],
      mcpLabel: "align MCP · 一次运行",
      mcpAgent: "Claude Code · #theme · 设置开关",
      calls: [
        { tool: "brief_get", arg: "#theme", result: "读取验收条件" },
        { tool: "board_claim", arg: "src/settings/**", result: "已声明路径" },
        { tool: "task_progress", arg: "开关完成，补测试", result: "写入时间线" },
        { tool: "task_ask", arg: "默认跟随系统还是浅色？", result: "进入待我处理" },
        { tool: "task_decision", arg: "默认跟随系统", result: "写入 decisions/" },
        { tool: "task_done", arg: "检查通过", result: "提交评审" },
      ],
    },
    dia: {
      context: {
        groups: [
          { label: "已定", items: ["深色模式 · 设计", "决策记录", "配色规范"] },
          { label: "草稿", items: ["跟随系统方案"] },
          { label: "归档", items: ["旧主题方案"] },
        ],
        docTitle: "深色模式 · 设计",
        meta: "归属 #深色模式 · 12-06 核对",
        lines: [
          "支持浅色、深色与跟随系统三种模式。",
          "颜色全部来自主题变量，组件内不写死颜色。",
          "设置页提供切换，默认跟随系统。",
        ],
        quoteLine: 2,
        quote: "默认跟随系统",
        note: "首次启动也跟随系统吗？",
        noteBy: "你",
        toTask: "转为任务",
        cards: {
          doc: ".md · 已定",
          html: ".html · 草稿",
          image: "截图",
          decision: "决策",
          decisionText: "默认跟随系统",
        },
      },
      board: {
        agents: [
          { name: "Ada", cli: "Claude Code" },
          { name: "Bob", cli: "Codex" },
          { name: "Cy", cli: "OpenCode" },
        ],
        idle: "空闲",
        busy: "执行中",
        wait: "待确认",
        queueTitle: "待我处理",
        queue: [
          { kind: "合并", title: "主题变量 → main", action: "合并" },
          { kind: "问题", title: "首次启动也跟随系统吗？", action: "答复" },
          { kind: "权限", title: "写入 .env.example", action: "允许" },
        ],
      },
      files: {
        repoNote: "仓库内 · 随 Git 版本化",
        homeNote: "仓库外 · 仅在本机",
        repo: [
          ["project.yaml", "项目定义"],
          ["nodes.yaml", "频道与工作树"],
          ["modules/*.md", "模块设计"],
          ["decisions/*.md", "决策记录"],
        ],
        home: [
          ["tasks/", "运行记录"],
          ["memories/", "全局记忆"],
          ["apps/", "个人应用"],
        ],
      },
    },
    local: {
      tag: "开源",
      title: "数据存储与开源",
      cmdLabel: "从源码运行",
      cmd: `git clone ${GH}.git && cd align && pnpm install && pnpm dev`,
      copy: "复制",
      copied: "已复制",
    },
    faq: {
      tag: "常见问题",
      title: "常见问题",
      items: [
        { q: "需要注册账号吗？", a: "不需要。打开任意本地 Git 仓库即可使用。" },
        {
          q: "支持哪些 Agent？",
          a: "Claude Code、Codex、Cursor、OpenCode、Copilot、Kimi、DeepSeek Harness 等本机 CLI。",
        },
        {
          q: "macOS 提示无法验证开发者，如何处理？",
          a: "官方发布的安装包已用 Developer ID 签名并通过 Apple 公证，可以直接打开；请把 Align 放进「应用程序」，应用内更新才能生效。只有自己在本机构建的应用才可能需要右键点击 Align 并选择「打开」。",
        },
      ],
    },
    closing: {
      title: "开始使用 Align",
      primaryCta: "下载 macOS 版（Apple 芯片）",
      secondaryCta: "查看源码",
    },
    footer: {
      summary: "面向 AI Agent 协作的开源项目看板。",
      attribution:
        "Align 原创代码采用 Apache-2.0；执行引擎、部分界面和个人应用内核包含遵循各自上游许可证的组件。详见 NOTICE。",
      cols: [
        {
          heading: "产品",
          links: [
            { label: "对比", href: "#why" },
            { label: "工作树", href: "#tiers" },
            { label: "功能", href: "#features" },
          ],
        },
        {
          heading: "资源",
          links: [
            { label: "常见问题", href: "#faq" },
            { label: "版本发布", href: `${GH}/releases` },
            { label: "问题反馈", href: `${GH}/issues` },
          ],
        },
        {
          heading: "开源",
          links: [
            { label: "GitHub", href: GH },
            { label: "许可证", href: `${GH}/blob/main/LICENSE` },
            { label: "参与贡献", href: `${GH}/blob/main/CONTRIBUTING.md` },
          ],
        },
      ],
    },
  },
  en: {
    lang: "en",
    title: "Align — An open-source project board for AI agents",
    description:
      "An open-source, local board that organizes projects into channels and work trees, so Claude Code, Codex and other local agents build in parallel while you make the calls.",
    githubRepo: GITHUB_REPO,
    nav: {
      why: "Comparison",
      plugins: "Plugins",
      integrations: "Integrations",
      docs: "Docs",
      features: "Features",
      builtin: "Built in",
      local: "Open source",
      download: "Download",
      switchLabel: "简体中文",
      menu: "Navigation",
      starLabel: "Star",
    },
    hero: {
      kicker: "Open source · Runs locally · No account",
      titleLine1: "Organize projects as work trees.",
      titleLine2: "Keep context in view.",
      sub: "Organize several AI agents on one work tree and run their tasks in parallel. You confirm the key decisions.",
      primaryCta: "Download for macOS (Apple Silicon)",
      sourceCta: "View source",
    },
    workTree: {
      front: {
        name: "Front-desk agent",
        caption: "Receives all messages and routes them to projects",
      },
      labels: { lead: "Project lead", owner: "Channel owner" },
      types: { feature: "Feature", bug: "Bug" },
      states: {
        ready: "Unassigned",
        run: "In progress",
        wait: "Needs you",
        review: "In review",
        done: "Done",
      },
      projects: [
        {
          name: "My app",
          lead: "ada",
          channels: [
            {
              name: "Dark mode",
              owner: "bob",
              items: [
                {
                  title: "Theme and colors",
                  p: 1,
                  s: "run",
                  who: ["bob", "cy"],
                  sub: [
                    { title: "Theme tokens", s: "done", who: ["bob"] },
                    { title: "Chart colors", s: "run", who: ["cy"], cycle: true },
                  ],
                },
                { title: "White flash on launch", p: 0, s: "run", who: ["bob"], cycle: true },
              ],
            },
            {
              name: "Sign-in",
              owner: "cy",
              items: [{ title: "GitHub sign-in", p: 1, s: "wait", who: ["cy"] }],
            },
          ],
        },
        {
          name: "Website",
          lead: "cy",
          channels: [
            {
              name: "Home",
              owner: "ada",
              items: [
                { title: "Hero redesign", p: 1, s: "run", who: ["ada", "bob"], cycle: true },
                { title: "Pricing page", p: 2, s: "ready", who: [] },
              ],
            },
          ],
        },
        {
          name: "Data platform",
          lead: "bob",
          channels: [
            {
              name: "Reports",
              owner: "cy",
              items: [{ title: "Weekly export", p: 2, s: "review", who: ["cy"], cycle: true }],
            },
          ],
        },
      ],
    },
    how: {
      ctx: {
        label: "Context · # Dark mode",
        composerLabel: "New task",
        groups: [
          {
            label: "Adopted",
            items: [
              { t: "Dark mode · design", m: "checked 12-06" },
              { t: "Decisions", m: "checked 12-05" },
              { t: "Color rules" },
            ],
          },
          { label: "Draft", items: [{ t: "Follow-system plan" }] },
          { label: "Archived", items: [{ t: "Old theme plan" }] },
        ],
        prompt: "Build the settings toggle, follow system by default. See",
        refs: ["@Dark mode · design", "@Decisions"],
        image: "night-screenshot.png",
        send: "Dispatch to Ada · Claude Code",
      },
      queue: {
        title: "Needs you",
        waiting: "Waiting",
        resumed: "Resumed",
        agents: [
          { who: "bob", name: "Bob", task: "White flash on launch" },
          { who: "cy", name: "Cy", task: "Reset link expiry" },
          { who: "ada", name: "Ada", task: "Settings toggle" },
        ],
        items: [
          { kind: "Permission", title: "Bob wants to write .env.example", action: "Allow" },
          { kind: "Question", title: "Cy: should links expire after 15 minutes?", action: "Reply" },
          { kind: "Merge", title: "Ada: settings toggle → main", action: "Merge" },
        ],
      },
      app: {
        ask: "Make a release checklist",
        reply: "Created “Release checklist” and pinned it to # Dark mode",
        channel: "Dark mode",
        tabs: ["Work tree", "Context", "Blackboard"],
        app: "Release checklist",
        rows: ["Tests pass", "Changelog", "Package & sign"],
        dsh: "Import a DeepSeek Harness plugin",
      },
      cli: {
        label: "Detected CLIs",
        rows: [
          { id: "claude", name: "Claude Code", ver: "2.1.220", s: "ok" },
          { id: "codex", name: "Codex", ver: "0.153.1", s: "ok" },
          { id: "cursor", name: "Cursor Agent", ver: "—", s: "missing" },
        ],
        states: { ok: "Ready", login: "Needs login", missing: "Not installed" },
        hints: { login: "Show login command", missing: "Show install command" },
        model: "Default model",
        perm: "Ask before writing",
        assign: "Bob · Codex assigned to # Dark mode",
      },
    },
    tiers: {
      tag: "Work tree",
      title: "Manage several projects on one work tree",
      items: [
        { title: "Project", body: "Followed by a project lead." },
        {
          title: "Channel",
          body: "Owned long-term by a channel owner.",
        },
        {
          title: "Item",
          body: "Has a priority and status, assigned to agents.",
        },
        {
          title: "Sub-task",
          body: "Worked on by several agents in parallel.",
        },
      ],
    },
    why: {
      tag: "Comparison",
      title: "How Align differs from other tools",
      items: [
        {
          title: "Structure-centred",
          body: "The default view is channels and the work tree, not a chat list.",
        },
        {
          title: "Data in your repository",
          body: "Project data is stored as plain text in the .work/ folder.",
        },
        { title: "Isolated tasks", body: "Each task runs on its own Git branch." },
        {
          title: "One queue for decisions",
          body: "Items that need your confirmation appear in one queue.",
        },
      ],
      compareCols: ["Align", "Issue-board tools", "Single-agent apps"],
      compare: [
        { label: "Main view", cells: ["Channels & work tree", "Issue board", "Chat list"] },
        { label: "Runs", cells: ["Locally, no account", "On a server", "Locally"] },
        { label: "Data", cells: ["Plain text in .work/", "Database", "Chat history"] },
        {
          label: "Multi-agent",
          cells: ["Breakdown · branches · checks", "Assign issues", "One chat"],
        },
        { label: "What needs you", cells: ["One queue", "Scattered", "Scattered"] },
      ],
      compareNote: "Based on each product's public documentation as of December 2026.",
    },
    features: {
      tag: "Features",
      title: "Core features",
      items: [
        {
          id: "context",
          title: "Context management",
          body: "Docs and decisions live on the channel and are @-referenced in tasks.",
          steps: [
            "Register and browse documents in the channel's Context tab",
            "Type @ to reference a document, or paste a screenshot, when creating a task",
            "Agents read this context while they work",
          ],
          diagram: "context",
        },
        {
          id: "board",
          title: "Needs-you queue",
          body: "Permission requests, questions and pending merges are handled in one place.",
          steps: [
            "When an agent needs confirmation, the item enters the queue",
            "Allow, reply or merge directly from the list",
            "The agent resumes and the item is removed",
          ],
          diagram: "board",
        },
        {
          id: "plugins",
          title: "Personal apps and plugins",
          body: "Generate small tools in chat and pin them to a channel, or import DeepSeek Harness plugins.",
          steps: [
            "Describe the tool you need in chat",
            "Preview and refine it with 200ms hot reload",
            "Pin it to the channel as a tab",
          ],
          diagram: "plugins",
        },
        {
          id: "agents",
          title: "Local agents",
          body: "Detects the CLIs you have signed in to and assigns them to projects or channels.",
          steps: [
            "Detects the 11 supported CLIs on launch",
            "Choose a model and permission level, then assign it to a project or channel",
            "Shows install and login commands when a CLI is missing or signed out",
          ],
          diagram: "agents",
        },
      ],
    },
    plugins: {
      tag: "Plugins",
      title: "Personal apps and plugins",
      points: [
        "One sentence, 200ms hot reload",
        "Pin to any channel",
        "Import DeepSeek Harness plugins",
      ],
      art: {
        ask: "Make a release checklist",
        appTitle: "Release checklist",
        appRows: ["Tests pass", "Changelog", "Package & sign"],
        pinTo: "Dark mode",
        dshLabel: "my-dsh-plugin/",
        dshNote: "Import a DSH plugin",
      },
    },
    integrations: {
      tag: "Integrations",
      title: "Supported agents",
      localLabel: "On this machine",
      agents: [
        { id: "claude", name: "Claude Code", proto: "stream-json" },
        { id: "codex", name: "Codex", proto: "app-server" },
        { id: "cursor", name: "Cursor Agent", proto: "ACP" },
        { id: "opencode", name: "OpenCode", proto: "ACP" },
        { id: "copilot", name: "GitHub Copilot", proto: "ACP" },
        { id: "kimi", name: "Kimi Code", proto: "ACP" },
        { id: "hermes", name: "Hermes Agent", proto: "ACP" },
        { id: "kiro", name: "Kiro", proto: "Native" },
        { id: "dsh", name: "DeepSeek Harness", proto: "Native" },
        { id: "antigravity", name: "Antigravity", proto: "Native" },
        { id: "pi", name: "Pi", proto: "One-shot" },
      ],
      extras: [
        {
          title: "MCP",
          body: "Inherits the MCP servers configured in each CLI and adds the built-in align MCP.",
        },
        {
          title: "Skills",
          body: "Keeps each CLI's existing skills and injects 6 collaboration skills.",
        },
        {
          title: "Plugins",
          body: "Supports importing client-side DeepSeek Harness plugins and building your own.",
        },
      ],
    },
    builtin: {
      tag: "Built in",
      title: "Built-in skills and the align MCP",
      skills: [
        { id: "align-core", name: "Core", body: "The protocol every agent shares" },
        { id: "align-coordinator", name: "Coordinator", body: "Split, dispatch, accept" },
        { id: "align-channel-worker", name: "Worker", body: "Build and test on its own branch" },
        {
          id: "align-adversarial-reviewer",
          name: "Review",
          body: "Check changes against criteria",
        },
        { id: "align-context-curator", name: "Context", body: "Curate decisions and memory" },
        { id: "align-app-creator", name: "App creator", body: "Build small tools in chat" },
      ],
      mcpLabel: "align MCP · one run",
      mcpAgent: "Claude Code · #theme · settings toggle",
      calls: [
        { tool: "brief_get", arg: "#theme", result: "Read acceptance criteria" },
        { tool: "board_claim", arg: "src/settings/**", result: "Path declared" },
        { tool: "task_progress", arg: "Toggle done, adding tests", result: "On the timeline" },
        {
          tool: "task_ask",
          arg: "Follow system or light by default?",
          result: "Sent to your queue",
        },
        { tool: "task_decision", arg: "Follow system by default", result: "Saved to decisions/" },
        { tool: "task_done", arg: "Checks pass", result: "Sent for review" },
      ],
    },
    dia: {
      context: {
        groups: [
          { label: "Adopted", items: ["Dark mode · design", "Decisions", "Color rules"] },
          { label: "Draft", items: ["Follow-system plan"] },
          { label: "Archived", items: ["Old theme plan"] },
        ],
        docTitle: "Dark mode · design",
        meta: "Owner #Dark mode · checked 12-06",
        lines: [
          "Light, dark and follow-system modes.",
          "All colors come from theme tokens; none are hard-coded.",
          "Settings has a toggle; follow system by default.",
        ],
        quoteLine: 2,
        quote: "follow system by default",
        note: "On first launch too?",
        noteBy: "You",
        toTask: "Make a task",
        cards: {
          doc: ".md · Adopted",
          html: ".html · Draft",
          image: "Screenshot",
          decision: "Decision",
          decisionText: "Follow system by default",
        },
      },
      board: {
        agents: [
          { name: "Ada", cli: "Claude Code" },
          { name: "Bob", cli: "Codex" },
          { name: "Cy", cli: "OpenCode" },
        ],
        idle: "Idle",
        busy: "Running",
        wait: "Waiting",
        queueTitle: "Needs you",
        queue: [
          { kind: "Merge", title: "Theme tokens → main", action: "Merge" },
          { kind: "Question", title: "Follow system on first launch?", action: "Reply" },
          { kind: "Permission", title: "Write .env.example", action: "Allow" },
        ],
      },
      files: {
        repoNote: "In the repo · versioned with Git",
        homeNote: "Outside the repo · this machine only",
        repo: [
          ["project.yaml", "Project definition"],
          ["nodes.yaml", "Channels and work tree"],
          ["modules/*.md", "Module designs"],
          ["decisions/*.md", "Decision records"],
        ],
        home: [
          ["tasks/", "Run history"],
          ["memories/", "Global memory"],
          ["apps/", "Personal apps"],
        ],
      },
    },
    local: {
      tag: "Open source",
      title: "Storage and open source",
      cmdLabel: "Run from source",
      cmd: `git clone ${GH}.git && cd align && pnpm install && pnpm dev`,
      copy: "Copy",
      copied: "Copied",
    },
    faq: {
      tag: "FAQ",
      title: "FAQ",
      items: [
        { q: "Do I need an account?", a: "No. Open any local Git repository to start." },
        {
          q: "Which agents are supported?",
          a: "Claude Code, Codex, Cursor, OpenCode, Copilot, Kimi, DeepSeek Harness and other local CLIs.",
        },
        {
          q: "macOS can't verify the developer?",
          a: "Official releases are signed with a Developer ID and notarized by Apple, so they open normally. Keep Align in Applications so in-app updates work. Only an app you build yourself may need a right-click and Open the first time.",
        },
      ],
    },
    closing: {
      title: "Get started with Align",
      primaryCta: "Download for macOS (Apple Silicon)",
      secondaryCta: "View source",
    },
    footer: {
      summary: "An open-source project board for AI agent collaboration.",
      attribution:
        "Original Align code is Apache-2.0. The execution engine, parts of the UI and the personal-app kernel include components under their own upstream licenses. See NOTICE.",
      cols: [
        {
          heading: "Product",
          links: [
            { label: "Comparison", href: "#why" },
            { label: "Work tree", href: "#tiers" },
            { label: "Features", href: "#features" },
          ],
        },
        {
          heading: "Resources",
          links: [
            { label: "FAQ", href: "#faq" },
            { label: "Releases", href: `${GH}/releases` },
            { label: "Issues", href: `${GH}/issues` },
          ],
        },
        {
          heading: "Open source",
          links: [
            { label: "GitHub", href: GH },
            { label: "License", href: `${GH}/blob/main/LICENSE` },
            { label: "Contributing", href: `${GH}/blob/main/CONTRIBUTING.md` },
          ],
        },
      ],
    },
  },
};
