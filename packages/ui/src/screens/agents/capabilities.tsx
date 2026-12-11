import { AgentNativeSkills } from "../skills/native-skills.js";
// Derived capability/navigation intent from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7,
// packages/views/agents/components/tabs/{skills-tab.tsx,mcp-config-tab.tsx,instructions-tab.tsx}.
// Align reuses the existing catalogue, user library and store-owned binding contracts.
import { useEffect, useRef, useState } from "react";
import { AgentMcp } from "../../components/mcp/agent-mcp.js";
import { SkillsCatalog } from "../../components/skills-catalog.js";
import { Button, SectionLabel } from "../../components/primitives.js";
import type { Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { useSkillCatalog, useStore } from "../../store.js";
import { agentOperationError } from "./operations.js";
import { AgentSectionLayout } from "./section-layout.js";

function AgentSkills({
  agent,
  save,
  busy,
}: {
  agent: Agent;
  save: (skills: string[]) => void;
  busy: boolean;
}) {
  const catalog = useSkillCatalog(agent.skills);
  const unresolved = agent.skills.filter(
    (reference) =>
      catalog.data &&
      !catalog.data.items.some(
        (item) => item.path === reference || item.aliases.includes(reference),
      ),
  );
  return (
    <section aria-label="Skills" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <SectionLabel>Skills</SectionLabel>
        <span className="flex-1" />
      </div>
      <fieldset disabled={busy} className="min-w-0 border-0 p-0">
        <SkillsCatalog selected={agent.skills} onChange={save} />
      </fieldset>
      {unresolved.map((reference) => (
        <div
          key={reference}
          className="flex min-w-0 items-center gap-2 border-t border-line-1 pt-2"
        >
          <span className="min-w-0 flex-1 truncate">
            {reference.startsWith("lib:") ? reference.slice(4).split("@")[0] : reference} ·{" "}
            {msg("未能确认所选版本")}
          </span>
          <Button
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={() => save(agent.skills.filter((item) => item !== reference))}
          >
            {msg("解绑")}
          </Button>
        </div>
      ))}
      <AgentNativeSkills
        agentId={agent.id}
        runtimeId={agent.runtime}
        disabled={agent.disabledRuntimeSkills}
      />
    </section>
  );
}
export function AgentCapabilities({ agent }: { agent: Agent }) {
  const s = useStore();
  const [text, setText] = useState(agent.instructions),
    [dirty, setDirty] = useState(false),
    prevAgentIdRef = useRef(agent.id),
    [section, setSection] = useState<"instructions" | "skills" | "mcp">("instructions"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (prevAgentIdRef.current !== agent.id) {
      prevAgentIdRef.current = agent.id;
      setText(agent.instructions);
      setDirty(false);
      return;
    }
    if (!dirty) setText(agent.instructions);
  }, [agent.id, agent.instructions, dirty]);
  const save = async (patch: Parameters<typeof s.updateAgent>[1], onSuccess?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await s.updateAgent(agent.id, patch);
      onSuccess?.();
    } catch (cause) {
      setError(agentOperationError(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AgentSectionLayout
      label={msg("智能体能力")}
      value={section}
      onChange={setSection}
      items={[
        { value: "instructions", label: msg("指令") },
        { value: "skills", label: msg("Skills") },
        { value: "mcp", label: "MCP" },
      ]}
    >
      <h2 className="mb-5 min-w-0 truncate text-[18px] font-semibold">
        {section === "instructions" ? msg("指令") : section === "skills" ? "Skills" : "MCP"}
      </h2>
      {error && (
        <p role="alert" className="text-[12px] text-red">
          {error}
        </p>
      )}
      {busy && (
        <p role="status" className="text-[12px] text-text-3">
          {msg("保存中…")}
        </p>
      )}
      {section === "instructions" ? (
        <section aria-label={msg("指令")}>
          <p className="mb-5 text-[13px] leading-relaxed text-text-3">
            {msg("告诉智能体怎样工作，以及需要始终记住的项目背景和偏好。支持 Markdown。")}
          </p>
          <textarea
            aria-label={msg("智能体指令")}
            value={text}
            disabled={busy}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setText(next);
              setDirty(next !== agent.instructions);
            }}
            onBlur={() => {
              if (text !== agent.instructions)
                void save({ instructions: text }, () => setDirty(false));
              else if (dirty) setDirty(false);
            }}
            placeholder={msg("写下工作方式、项目背景和偏好…")}
            rows={Math.min(20, Math.max(10, text.split("\n").length + 1))}
            className="w-full resize-y rounded-lg border border-line-1 bg-panel px-3 py-2 text-[13px] leading-relaxed text-text-1 outline-none focus:border-line-2"
          />
        </section>
      ) : section === "skills" ? (
        <AgentSkills agent={agent} busy={busy} save={(skills) => void save({ skills })} />
      ) : (
        <AgentMcp agentId={agent.id} />
      )}
    </AgentSectionLayout>
  );
}
