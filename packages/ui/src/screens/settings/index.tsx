import {
  IconAdjustments,
  IconArrowLeft,
  IconBooks,
  IconInfoCircle,
  IconPlugConnected,
  IconTerminal2,
} from "@tabler/icons-react";
import { type ComponentType, type ReactNode } from "react";

import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useShell } from "../../shell/shell-context.js";
import { useStore, useViewState } from "../../store.js";

import { ThemeSetting } from "./appearance.js";
import { AboutSettings, PlatformSettings } from "./platform.js";
import { PlanningSettings } from "./planning.js";
import { AgentProjectSettings, ProjectSettings } from "./project.js";
import { RuntimesSettings } from "./runtimes.js";

export { ThemeSetting } from "./appearance.js";

type SettingsPage = "general" | "cli" | "service" | "about" | "project";

interface Category {
  id: SettingsPage;
  label: string;
  description: string;
  icon: ComponentType<{ size?: number }>;
}

interface Group {
  label: string;
  items: Category[];
}

function groups(projectName: string): Group[] {
  return [
    {
      label: msg("本机"),
      items: [
        {
          id: "general",
          label: msg("通用"),
          description: msg("主题、界面语言与通知"),
          icon: IconAdjustments,
        },
        {
          id: "cli",
          label: "CLI",
          description: msg("本机已安装的 CLI、程序路径与环境变量"),
          icon: IconTerminal2,
        },
        {
          id: "service",
          label: msg("后台服务"),
          description: msg("后台服务的状态、日志与诊断"),
          icon: IconPlugConnected,
        },
        {
          id: "about",
          label: msg("关于与更新"),
          description: msg("当前版本与可用更新能力"),
          icon: IconInfoCircle,
        },
      ],
    },
    {
      label: msg("本项目 · {0}", projectName),
      items: [
        {
          id: "project",
          label: msg("项目"),
          description: msg("仓库、分支、检查与规划偏好"),
          icon: IconBooks,
        },
      ],
    },
  ];
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-7 first:mt-0">
      <div className="mb-2">
        <h2 className="text-[14px] font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-[11.5px] text-text-3">{description}</p>}
      </div>
      <div className="divide-y divide-line-1 rounded-xl bg-panel-2 px-4">{children}</div>
    </section>
  );
}

export function SettingsScreen() {
  const s = useStore();
  const shell = useShell();
  const [page, setPage] = useViewState<SettingsPage>("settings.category", "general");
  if (!s.project) return null;
  const grouped = groups(s.project.name);
  const all = grouped.flatMap((group) => group.items);
  const selected = all.find((category) => category.id === page) ?? all[0]!;
  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-shell md:flex-row">
      <aside className="flex min-w-0 max-w-full shrink-0 flex-col border-b border-line-1 px-3 pb-3 pt-(--card-inset) md:w-[228px] md:border-b-0 md:pb-4">
        <div
          data-titlebar-row
          className="drag-region -mx-3 mb-2 flex min-w-0 items-center justify-between gap-2 pl-[max(0.75rem,calc(var(--controls-inset)+8px))] pr-3"
        >
          <button
            type="button"
            onClick={shell.exitSettings}
            className="no-drag inline-flex h-(--row) min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-text-2 transition-colors hover:bg-hover hover:text-text-1"
          >
            <IconArrowLeft size={15} className="shrink-0" />
            <span className="min-w-0 truncate">{msg("返回工作台")}</span>
          </button>
        </div>

        <h1 className="mb-2 min-w-0 truncate px-2.5 text-[14px] font-semibold text-text-1">
          {msg("设置")}
        </h1>

        <nav
          aria-label={msg("设置分类")}
          className="flex min-w-0 max-w-full flex-1 gap-1 overflow-x-auto md:flex-col md:overflow-y-auto md:[scrollbar-gutter:stable]"
        >
          {grouped.map((group) => (
            <div key={group.label} className="flex min-w-0 gap-1 md:flex-col">
              <p className="mt-2 min-w-0 shrink-0 truncate px-2.5 text-[11px] text-text-3 md:mb-0.5 md:first:mt-0">
                {group.label}
              </p>
              {group.items.map((category) => {
                const Icon = category.icon;
                const active = category.id === selected.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    title={category.label}
                    onClick={() => setPage(category.id)}
                    className={cn(
                      "flex h-(--row) min-w-[132px] cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left transition-colors md:min-w-0 md:w-full",
                      active ? "bg-selected font-medium text-text-1" : "text-text-2 hover:bg-hover",
                    )}
                  >
                    <Icon size={16} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px]">{category.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <main className="min-h-0 min-w-0 flex-1 overflow-hidden p-2 md:pl-0">
        <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line-1 bg-panel">
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-6 pb-12 pt-7 [scrollbar-gutter:stable] md:px-10">
            <div className="mx-auto max-w-[820px]">
              <div className="mb-6">
                <h1 className="text-[21px] font-semibold tracking-[-0.015em]">{selected.label}</h1>
                <p className="mt-1 text-[12.5px] text-text-3">{selected.description}</p>
              </div>
              {selected.id === "general" && (
                <Section title={msg("显示与语言")} description={msg("这些偏好只保存在这台电脑上")}>
                  <ThemeSetting />
                </Section>
              )}
              {selected.id === "cli" && (
                <Section
                  title={msg("CLI 连接")}
                  description={msg("管理已安装的本地 CLI 运行时与环境变量")}
                >
                  <div className="py-2">
                    <RuntimesSettings />
                  </div>
                </Section>
              )}
              {selected.id === "service" && (
                <Section title={msg("后台服务")}>
                  <PlatformSettings />
                </Section>
              )}
              {selected.id === "about" && (
                <Section title={msg("更新与关于")}>
                  <AboutSettings />
                </Section>
              )}
              {selected.id === "project" && (
                <>
                  <Section title={msg("项目与仓库")}>
                    <ProjectSettings />
                  </Section>
                  <Section title={msg("智能体")}>
                    <AgentProjectSettings />
                  </Section>
                  <Section
                    title={msg("规划与拆解")}
                    description={msg("总负责拆目标时参考的材料，以及提案接受后的去向")}
                  >
                    <PlanningSettings />
                  </Section>
                </>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
