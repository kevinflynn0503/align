// Library interactions reference Multica 00e24a8 skills-page.tsx.
// Profile cards use its skill-detail-page.tsx identity/usage fields with Align ownership and tokens.
import type { SkillCatalogEntry } from "@align/contracts";
import { TextInput } from "@mantine/core";
import {
  IconArrowLeft,
  IconBolt,
  IconCheck,
  IconChevronRight,
  IconCopy,
  IconPlus,
  IconSearch,
  IconSparkles,
} from "@tabler/icons-react";
import { useState } from "react";
import { Markdown } from "../../components/markdown.js";
import { Button, Segment } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useSkillCatalog, useSkillFile, useSkillLibrary, useStore } from "../../store.js";
import { Header } from "../../shell/TopBar.js";
import { CreateSkill } from "./create.js";
import { SkillDetail } from "./detail.js";
import { SkillCard } from "./skill-card.js";
import { skillSourceLabel } from "./source-label.js";

function builtinRoleSummary(name: string): string {
  switch (name) {
    case "align":
      return msg("所有 Agent 执行回合自动注入（命令协议与停点纪律）");
    case "align-core":
      return msg("所有 Agent 角色自动注入（三级协同、黑板与记忆核心规程）");
    case "align-coordinator":
      return msg("总负责（Coordinator）角色自动注入");
    case "align-channel-worker":
      return msg("执行者（Worker）角色自动注入");
    case "align-adversarial-reviewer":
      return msg("审查者（Reviewer）角色自动注入");
    case "align-app-creator":
      return msg("总负责角色自动注入（Creator 个人应用开发规程）");
    case "align-ui-kit":
      return msg("总负责角色自动注入（从项目代码整理并登记组件库）");
    case "align-context-curator":
      return msg("所有角色自动注入（上下文与决策文档维护）");
    default:
      return msg("按角色自动注入");
  }
}

function BuiltinSkillDetail({ entry, onBack }: { entry: SkillCatalogEntry; onBack: () => void }) {
  const file = useSkillFile({ name: entry.name, path: "SKILL.md" });
  const [mode, setMode] = useState<"preview" | "raw">("preview");
  const [copied, setCopied] = useState(false);

  const rawContent = file.data?.content ?? "";
  const previewBody = rawContent.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");

  const handleCopy = async () => {
    if (!rawContent) return;
    try {
      await navigator.clipboard.writeText(rawContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Clipboard write unavailable in headless environments. */
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-line-1 px-6 py-3">
        <Button variant="ghost" leftSection={<IconArrowLeft size={14} />} onClick={onBack}>
          {msg("返回 Skills")}
        </Button>
        <IconBolt size={15} className="shrink-0 text-purple" />
        <span className="min-w-0 flex-1 truncate font-mono text-[14px] font-semibold text-text-1">
          {entry.name}
        </span>
        <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-purple px-2 py-0.5 text-[11px] font-medium text-purple">
          {msg("内置只读")}
        </span>
        <Segment
          value={mode}
          onChange={setMode}
          items={[
            { value: "preview", label: msg("预览") },
            { value: "raw", label: msg("原文") },
          ]}
        />
        <Button
          variant="secondary"
          size="xs"
          disabled={!rawContent}
          leftSection={copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
          onClick={() => void handleCopy()}
        >
          {copied ? msg("已复制") : msg("复制")}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto flex w-full max-w-[960px] min-w-0 flex-col gap-5">
          <div className="rounded-xl border border-line-1 bg-panel-2 p-4">
            {entry.description && (
              <p className="text-[13px] leading-relaxed text-text-1">{entry.description}</p>
            )}
            <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-text-3">
              <span className="min-w-0 truncate">{builtinRoleSummary(entry.name)}</span>
              <span className="shrink-0 whitespace-nowrap font-mono text-[11px]">SKILL.md</span>
            </div>
          </div>

          {file.isPending ? (
            <p role="status" className="text-[13px] text-text-3">
              {msg("加载中…")}
            </p>
          ) : file.error ? (
            <div className="rounded-xl border border-line-1 bg-tint-red p-4 text-[13px] text-red">
              <p role="alert">{file.error.message}</p>
            </div>
          ) : mode === "preview" ? (
            <div className="rounded-xl border border-line-1 bg-panel p-6">
              <Markdown content={previewBody || rawContent} />
            </div>
          ) : (
            <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-xl border border-line-1 bg-panel-2 p-5 font-mono text-[12px] leading-relaxed text-text-1">
              {rawContent}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

export function SkillsScreen({ selectedName }: { selectedName?: string }) {
  const store = useStore(),
    query = useSkillLibrary(),
    catalog = useSkillCatalog(),
    [creating, setCreating] = useState<false | "add" | "scan">(false),
    [search, setSearch] = useState("");
  const open = (name: string) => store.go(`skill:${encodeURIComponent(name)}`);
  const item = query.data?.items.find((entry) => entry.name === selectedName);
  const allBuiltins = (catalog.data?.items ?? []).filter((entry) => entry.status === "builtin");
  const builtinItem = !item ? allBuiltins.find((entry) => entry.name === selectedName) : undefined;
  const needle = search.trim().toLocaleLowerCase();
  const builtins = allBuiltins.filter((entry) =>
    `${entry.name} ${entry.description}`.toLocaleLowerCase().includes(needle),
  );
  const matching = (query.data?.items ?? []).filter((entry) =>
    `${entry.name} ${entry.description} ${skillSourceLabel(entry.lock.source)}`
      .toLocaleLowerCase()
      .includes(needle),
  );
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <Header
        title={msg("Skills")}
        right={
          <>
            {!selectedName && (
              <TextInput
                className="w-56 min-w-0"
                aria-label={msg("搜索 Skills")}
                placeholder={msg("搜索名称、用途或来源")}
                leftSection={<IconSearch size={15} />}
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
            )}
            <Button variant="secondary" onClick={() => setCreating("scan")}>
              {msg("扫描本机")}
            </Button>
            <Button
              variant="primary"
              leftSection={<IconPlus size={14} />}
              onClick={() => setCreating("add")}
            >
              {msg("添加 Skill")}
            </Button>
          </>
        }
      />
      {query.isPending ? (
        <p role="status" className="p-5">
          {msg("加载中…")}
        </p>
      ) : query.error ? (
        <div className="p-5">
          <p role="alert">{query.error.message}</p>
          <Button onClick={() => void query.refetch()}>{msg("重试")}</Button>
        </div>
      ) : selectedName ? (
        item ? (
          <SkillDetail key={item.name} item={item} onBack={() => store.go("skills")} />
        ) : builtinItem ? (
          <BuiltinSkillDetail
            key={builtinItem.name}
            entry={builtinItem}
            onBack={() => store.go("skills")}
          />
        ) : catalog.isPending ? (
          <p role="status" className="p-5">
            {msg("加载中…")}
          </p>
        ) : (
          <div className="p-5">
            <p role="status">{msg("这个 Skill 已不存在")}</p>
            <Button onClick={() => store.go("skills")}>{msg("返回 Skills")}</Button>
          </div>
        )
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="mx-auto flex max-w-[1280px] min-w-0 flex-col gap-5">
            <p className="min-w-0 break-words text-[13px] leading-relaxed text-text-3">
              {msg(
                "把常用指令和支持文件整理成 Skill，再关联到 Agent。点击任意内置或用户 Skill 可查看完整内容。",
              )}
            </p>
            {builtins.length > 0 && (
              <section aria-label={msg("内置产品 Skills")} className="flex flex-col gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <h2 className="min-w-0 truncate text-[13px] font-semibold text-text-1">
                    {msg("内置产品 Skills")}
                  </h2>
                  <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-purple px-2 py-0.5 text-[11px] font-medium text-purple">
                    {msg("按角色自动注入")}
                  </span>
                  <span className="shrink-0 whitespace-nowrap font-mono text-[12px] tabular-nums text-text-3">
                    {builtins.length}
                  </span>
                </div>
                <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3">
                  {builtins.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => open(entry.name)}
                      className="group flex min-w-0 cursor-pointer flex-col gap-2 rounded-xl border border-line-1 bg-panel p-4 text-left transition-colors hover:border-line-2 hover:bg-hover"
                    >
                      <div className="flex w-full min-w-0 items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <IconBolt size={14} className="shrink-0 text-purple" />
                          <span className="min-w-0 truncate font-mono text-[13px] font-semibold text-text-1">
                            {entry.name}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <span className="shrink-0 whitespace-nowrap rounded-md bg-block px-1.5 py-0.5 text-[10.5px] text-text-3">
                            {msg("内置")}
                          </span>
                          <IconChevronRight
                            size={14}
                            className="shrink-0 text-text-3 transition-colors group-hover:text-text-1"
                          />
                        </div>
                      </div>
                      {entry.description && (
                        <p className="line-clamp-3 break-words text-[12px] leading-[1.6] text-text-2">
                          {entry.description}
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              </section>
            )}
            <div className="flex min-w-0 items-center gap-3">
              <span className="min-w-0 truncate text-[12px] tabular-nums text-text-3">
                {msg("{0} 个 Skill", matching.length)}
              </span>
            </div>
            {matching.length ? (
              <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4">
                {matching.map((entry) => (
                  <SkillCard
                    key={entry.name}
                    item={entry}
                    agents={store.agents}
                    repoRoot={store.project?.repoRoot}
                    open={() => open(entry.name)}
                  />
                ))}
              </div>
            ) : (
              <div className="flex min-h-[280px] min-w-0 flex-col items-center justify-center gap-3 rounded-xl border border-line-1 bg-panel px-6 py-10 text-center">
                <IconSparkles size={32} stroke={1.4} className="shrink-0 text-text-3" />
                <p className="min-w-0 max-w-full truncate text-[15px] font-medium">
                  {search.trim() ? msg("没有匹配的 Skill") : msg("添加你的第一个 Skill")}
                </p>
                {!search.trim() && (
                  <Button onClick={() => setCreating("add")}>{msg("添加 Skill")}</Button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {creating && (
        <CreateSkill
          {...(creating === "scan" ? { initialMethod: "runtime" as const } : {})}
          onClose={() => setCreating(false)}
          onCreated={(name) => {
            setCreating(false);
            open(name);
          }}
        />
      )}
    </div>
  );
}
