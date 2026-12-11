import { defineConfig, type DefaultTheme } from "vitepress";

/** Sidebar shared by both languages; `p` prefixes the locale path. */
function sidebar(p: string, t: Record<string, string>): DefaultTheme.SidebarItem[] {
  return [
    {
      text: t.start,
      items: [
        { text: t.introduction, link: `${p}/introduction` },
        { text: t.quickStart, link: `${p}/quick-start` },
        { text: t.concepts, link: `${p}/concepts` },
      ],
    },
    {
      text: t.guides,
      collapsed: false,
      items: [
        { text: t.guidesOverview, link: `${p}/guides/` },
        { text: t.workTree, link: `${p}/guides/work-tree` },
        { text: t.coordinator, link: `${p}/guides/coordinator` },
        { text: t.dispatch, link: `${p}/guides/dispatch` },
        { text: t.review, link: `${p}/guides/review-merge` },
        { text: t.context, link: `${p}/guides/context` },
        { text: t.notes, link: `${p}/guides/notes-memories` },
        { text: t.apps, link: `${p}/guides/personal-apps` },
        { text: t.dsh, link: `${p}/guides/dsh-import` },
        { text: t.uiKit, link: `${p}/guides/ui-library` },
      ],
    },
    {
      text: t.reference,
      items: [
        { text: t.integrations, link: `${p}/integrations` },
        { text: t.plugins, link: `${p}/plugins` },
        { text: t.contextMethod, link: `${p}/context-method` },
        { text: t.faq, link: `${p}/faq` },
      ],
    },
  ];
}

const zh = {
  start: "开始",
  introduction: "介绍",
  quickStart: "快速上手",
  concepts: "核心概念",
  guides: "使用指南",
  guidesOverview: "总览",
  workTree: "工作树",
  coordinator: "总负责对话与提议",
  dispatch: "派发与工作树隔离",
  review: "评审与合并",
  context: "上下文与批注",
  notes: "笔记与记忆",
  apps: "个人应用",
  dsh: "导入 DSH 插件",
  uiKit: "UI 组件库预览",
  reference: "参考",
  integrations: "接入",
  plugins: "开发插件",
  contextMethod: "上下文管理方法",
  faq: "常见问题",
};

const en = {
  start: "Start",
  introduction: "Introduction",
  quickStart: "Quick start",
  concepts: "Concepts",
  guides: "Guides",
  guidesOverview: "Overview",
  workTree: "Work tree",
  coordinator: "Coordinator chat and proposals",
  dispatch: "Dispatch and worktrees",
  review: "Review and merge",
  context: "Context and annotations",
  notes: "Notes and memories",
  apps: "Personal apps",
  dsh: "Import DSH plugins",
  uiKit: "UI component library",
  reference: "Reference",
  integrations: "Integrations",
  plugins: "Building apps and plugins",
  contextMethod: "Context method",
  faq: "FAQ",
};

export default defineConfig({
  // GitHub Pages serves the docs under /<repo>/docs/; DOCS_BASE says so at build time.
  base: process.env.DOCS_BASE ?? "/",
  title: "Align",
  cleanUrls: true,
  lastUpdated: false,
  head: [
    ["link", { rel: "icon", type: "image/png", href: "/align-mark.png" }],
    ["meta", { name: "theme-color", content: "#f5f4f2" }],
  ],
  locales: {
    root: {
      label: "简体中文",
      lang: "zh-CN",
      description: "Align 使用文档：把本机 AI CLI 组织成一支安静的个人工程队。",
      themeConfig: {
        nav: [
          { text: "快速上手", link: "/quick-start" },
          { text: "使用指南", link: "/guides/" },
          { text: "接入", link: "/integrations" },
          { text: "开发插件", link: "/plugins" },
          { text: "常见问题", link: "/faq" },
        ],
        sidebar: sidebar("", zh),
        outline: { label: "本页内容", level: [2, 3] },
        docFooter: { prev: "上一页", next: "下一页" },
        darkModeSwitchLabel: "外观",
        sidebarMenuLabel: "菜单",
        returnToTopLabel: "回到顶部",
        langMenuLabel: "切换语言",
        lightModeSwitchTitle: "切换到浅色",
        darkModeSwitchTitle: "切换到深色",
        notFound: {
          title: "页面不存在",
          quote: "这个页面可能已经移动，或者还没写。",
          linkLabel: "回到首页",
          linkText: "回到首页",
        },
      },
    },
    en: {
      label: "English",
      lang: "en",
      link: "/en/",
      description:
        "Align documentation: organize your local AI CLIs into a quiet personal engineering team.",
      themeConfig: {
        nav: [
          { text: "Quick start", link: "/en/quick-start" },
          { text: "Guides", link: "/en/guides/" },
          { text: "Integrations", link: "/en/integrations" },
          { text: "Plugins", link: "/en/plugins" },
          { text: "FAQ", link: "/en/faq" },
        ],
        sidebar: sidebar("/en", en),
      },
    },
  },
  themeConfig: {
    logo: "/align-mark.png",
    siteTitle: "Align",
    socialLinks: [{ icon: "github", link: "https://github.com/kevinflynn0503/align" }],
    search: {
      provider: "local",
      options: {
        locales: {
          root: {
            translations: {
              button: { buttonText: "搜索文档", buttonAriaLabel: "搜索文档" },
              modal: {
                displayDetails: "显示详情",
                resetButtonTitle: "清除",
                backButtonTitle: "关闭",
                noResultsText: "没有找到结果",
                footer: {
                  selectText: "选择",
                  selectKeyAriaLabel: "回车",
                  navigateText: "切换",
                  navigateUpKeyAriaLabel: "上方向键",
                  navigateDownKeyAriaLabel: "下方向键",
                  closeText: "关闭",
                  closeKeyAriaLabel: "Esc",
                },
              },
            },
          },
        },
      },
    },
  },
  markdown: {
    config(md) {
      const fence = md.renderer.rules.fence!;
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]!;
        if (token.info.trim() === "mermaid") {
          return `<Mermaid code="${encodeURIComponent(token.content)}" />`;
        }
        return fence(tokens, idx, options, env, self);
      };
    },
  },
});
