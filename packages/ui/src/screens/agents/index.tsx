// The project's Agent roster is its team. Identity/card composition references Multica 00e24a8
// agents-page.tsx and agent-profile-card.tsx; Align retains its own records and actions.
import { Select, TextInput } from "@mantine/core";
import { IconCopy, IconPlus, IconSearch } from "@tabler/icons-react";
import { useState } from "react";
import { CreateMenu } from "../../components/create-menu.js";
import { Button } from "../../components/primitives.js";
import type { Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { useAgentStates, useStore, useViewState } from "../../store.js";
import { Header } from "../../shell/TopBar.js";
import { AgentEditor } from "./editor.js";
import { ArchiveAgentModal } from "./archive-agent.js";
import { AgentTile } from "./tile.js";
import { AgentReadState } from "./data-state.js";
import { openAgentTab } from "./detail.js";
import { agentOperationError } from "./operations.js";
export { AgentEditor } from "./editor.js";

export function AgentsScreen() {
  const s = useStore(),
    query = useAgentStates();
  const [editing, setEditing] = useState<{ duplicateSource?: Agent } | null>(null);
  const [scope, setScope] = useViewState<"active" | "archived">("agents.scope", "active");
  const [search, setSearch] = useState("");
  const [retiring, setRetiring] = useState<Agent | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const agents = s.agents
    .filter((agent) => agent.archived === (scope === "archived"))
    .filter((agent) =>
      [agent.name, agent.description, agent.providerName, agent.model]
        .join(" ")
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(b.id === s.project?.coordinatorId) - Number(a.id === s.project?.coordinatorId) ||
        a.name.localeCompare(b.name),
    );
  const lifecycle = async (agent: Agent, archived: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await s.updateAgent(agent.id, { archived });
    } catch (cause) {
      setError(agentOperationError(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <Header
        title={msg("小队")}
        right={
          <>
            <TextInput
              aria-label={msg("搜索小队成员")}
              placeholder={msg("搜索成员…")}
              leftSection={<IconSearch size={14} />}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              className="w-[220px] min-w-0 max-w-full"
            />
            <Select
              aria-label={msg("成员范围")}
              value={scope}
              onChange={(value) => value && setScope(value as "active" | "archived")}
              data={[
                { value: "active", label: msg("当前成员") },
                { value: "archived", label: msg("已归档") },
              ]}
              allowDeselect={false}
              className="w-[112px] min-w-0"
            />
            <CreateMenu
              choices={[
                {
                  id: "new",
                  label: msg("选择 CLI 新建"),
                  icon: <IconPlus size={14} />,
                  isDefault: true,
                  onSelect: () => setEditing({}),
                },
                ...s.agents
                  .filter((agent) => !agent.archived)
                  .slice(0, 6)
                  .map((agent) => ({
                    id: `copy:${agent.id}`,
                    label: msg("复制 {0}", agent.name),
                    icon: <IconCopy size={14} />,
                    onSelect: () => setEditing({ duplicateSource: agent }),
                  })),
              ]}
              trigger={
                <Button
                  variant="primary"
                  disabled={!s.project}
                  leftSection={<IconPlus size={14} />}
                >
                  {msg("新建智能体")}
                </Button>
              }
            />
          </>
        }
      />
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-6 pb-5 pt-1 text-[12px] text-text-3">
        <span className="min-w-0 truncate font-medium text-text-2" title={s.project?.repoRoot}>
          {s.project?.name ?? "—"}
        </span>
        <p className="min-w-0 break-words">
          {msg("项目中的智能体共同组成小队，由总负责协调工作。")}
        </p>
        <span className="min-w-0 truncate tabular-nums">{msg("{0} 位成员", agents.length)}</span>
      </div>
      {error && (
        <p role="alert" className="px-6 pb-3 text-[12px] text-red">
          {error}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] px-6 pb-6">
        <AgentReadState pending={query.isPending} error={query.error} retry={query.refetch} />
        <section
          aria-label={msg("小队成员")}
          className="grid min-w-0 auto-rows-fr grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] items-stretch gap-4"
        >
          {agents.map((agent) => (
            <AgentTile
              key={agent.id}
              a={agent}
              busy={busy}
              onEdit={() => {
                openAgentTab("settings");
                s.go(`agent:${agent.id}`);
              }}
              onCopy={() => setEditing({ duplicateSource: agent })}
              onArchive={() => setRetiring(agent)}
              onRestore={() => void lifecycle(agent, false)}
            />
          ))}
        </section>
        {!agents.length && !query.isPending && (
          <p
            role="status"
            className="min-w-0 break-words py-12 text-center text-[13px] text-text-3"
          >
            {search.trim()
              ? msg("没有匹配的成员")
              : scope === "archived"
                ? msg("没有已归档的成员")
                : msg("还没有智能体，先创建一个。")}
          </p>
        )}
      </div>
      {editing && (
        <AgentEditor
          key={editing.duplicateSource?.id ?? "new"}
          agent={null}
          {...(editing.duplicateSource ? { duplicateSource: editing.duplicateSource } : {})}
          opened
          onClose={() => setEditing(null)}
        />
      )}
      <ArchiveAgentModal agent={retiring} onClose={() => setRetiring(null)} />
    </div>
  );
}
