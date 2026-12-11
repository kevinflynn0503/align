import type { WorkAssignee } from "@align/contracts";
import { IconUserOff } from "@tabler/icons-react";
import { useState } from "react";
import type { Agent, Runtime } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { useStore, useProjectPeopleActions } from "../../store.js";
import { AgentAvatar } from "../agent-avatar.js";
import { PersonMark } from "./marks.js";
import { PickerGroup, PickerOption, PropertyPicker } from "./property-picker.js";
export interface Owner {
  assignment: WorkAssignee | null;
  label: string;
}

export function OwnerPicker({
  assignment,
  agent,
  label,
  inherited,
  inheritedAssignment,
  agents,
  runtimes,
  onChange,
}: {
  assignment?: WorkAssignee | null | undefined;
  agent: Agent | undefined;
  label: string;
  inherited?: Agent | undefined;
  inheritedAssignment?: WorkAssignee | null | undefined;
  agents: readonly Agent[];
  runtimes: readonly Runtime[];
  onChange: (owner: Owner) => void;
}) {
  const s = useStore();
  const workspace = useProjectPeopleActions();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const match = (name: string) => !q || name.toLowerCase().includes(q);
  const live = agents.filter((a) => !a.archived && match(a.name));
  const people = s.people.filter((p) => !p.archived && match(p.name));
  const resolved = assignment ?? (!label ? inheritedAssignment : null);
  const chosenPerson =
    resolved?.kind === "person" ? s.people.find((p) => p.id === resolved.id) : undefined;
  const shown = chosenPerson?.name ?? agent?.name ?? (label ? msg("未关联：{0}", label) : "");
  const icon = agent ? <AgentAvatar agent={agent} size={18} /> : <PersonMark />;
  const face = shown ? (
    <>
      {icon}
      <span className="min-w-0 truncate">
        {!assignment && !label && inheritedAssignment ? msg("{0} 负责 · 继承自上级", shown) : shown}
      </span>
    </>
  ) : inherited ? (
    <>
      <AgentAvatar agent={inherited} size={18} />
      <span className="min-w-0 truncate text-text-3">
        {msg("{0} 负责 · 继承自上级", inherited.name)}
      </span>
    </>
  ) : (
    <>
      <PersonMark />
      <span className="min-w-0 truncate text-text-3">{msg("未指定")}</span>
    </>
  );
  return (
    <PropertyPicker
      label={msg("负责人")}
      trigger={face}
      searchable
      searchPlaceholder={msg("选择智能体或本地联系人")}
      onSearch={setQuery}
      onSelect={(value) => {
        if (value === "none") return onChange({ assignment: null, label: "" });
        if (value === "create-person") {
          void workspace
            .createPerson({ name: query.trim(), description: "" })
            .then((p) => onChange({ assignment: { kind: "person", id: p.id }, label: p.name }))
            .catch(() => undefined);
          return;
        }
        const at = value.indexOf(":");
        const kind = value.slice(0, at);
        const id = value.slice(at + 1);
        if (kind === "agent") {
          const a = agents.find((a) => a.id === id);
          if (a) onChange({ assignment: { kind, id }, label: a.name });
        }
        if (kind === "person") {
          const p = s.people.find((p) => p.id === id);
          if (p) onChange({ assignment: { kind, id }, label: p.name });
        }
      }}
    >
      {!q && (
        <PickerOption
          value="none"
          selected={!assignment && !agent && !label}
          icon={<IconUserOff />}
        >
          {msg("未指定")}
        </PickerOption>
      )}
      {!!live.length && (
        <PickerGroup label={msg("智能体")}>
          {live.map((a) => (
            <PickerOption
              key={a.id}
              value={`agent:${a.id}`}
              selected={assignment?.kind === "agent" && assignment.id === a.id}
              icon={<AgentAvatar agent={a} size={18} badge={false} />}
              trailing={runtimes.find((r) => r.id === a.runtime)?.name ?? a.providerName}
            >
              {a.name}
            </PickerOption>
          ))}
        </PickerGroup>
      )}
      {!!people.length && (
        <PickerGroup label={msg("本地联系人")}>
          {people.map((p) => (
            <PickerOption
              key={p.id}
              value={`person:${p.id}`}
              selected={assignment?.kind === "person" && assignment.id === p.id}
              icon={<PersonMark />}
            >
              {p.name}
            </PickerOption>
          ))}
        </PickerGroup>
      )}
      {q && !s.people.some((p) => p.name.toLowerCase() === q) && (
        <PickerOption value="create-person" icon={<PersonMark />}>
          {msg("新建本地联系人「{0}」", query.trim())}
        </PickerOption>
      )}
      {workspace.error && (
        <span role="alert" className="min-w-0 break-words text-red">
          {workspace.error}
        </span>
      )}
    </PropertyPicker>
  );
}
