import { Menu, TextInput } from "@mantine/core";
import {
  IconApps,
  IconAt,
  IconBrain,
  IconFile,
  IconFileText,
  IconHash,
  IconMessageReport,
} from "@tabler/icons-react";
import { useState } from "react";

import { IconButton, StatusText } from "../components/primitives.js";
import { msg } from "../lib/i18n.js";

import {
  CANDIDATE_KINDS,
  type Candidate,
  candidateKindLabel,
  useReferenceCandidates,
} from "./reference-candidates.js";

function icon(item: Candidate) {
  switch (item.kind) {
    case "channel":
      return <IconHash size={14} className="text-purple" />;
    case "doc":
      return <IconFileText size={14} className="text-blue" />;
    case "feedback":
      return <IconMessageReport size={14} className="text-amber" />;
    case "file":
      return <IconFile size={14} />;
    case "memory":
      return <IconBrain size={14} className="text-blue" />;
    case "app":
      return <IconApps size={14} className="text-green" />;
    case "task":
      return item.status ? <StatusText status={item.status} /> : null;
  }
}

/** `@` a channel, document, feedback, file, memory, app, or task: it lands in the message as a reference the Agent can open. */
export function ReferenceMenu({
  node,
  onPick,
}: {
  /** Node whose own channel and context come first; absent on the coordinator screen. */
  node?: string | undefined;
  onPick: (ref: string) => void;
}) {
  const [q, setQ] = useState("");
  const [opened, setOpened] = useState(false);
  const items = useReferenceCandidates({ node, query: q.trim(), enabled: opened, limit: 1.3 });

  return (
    <Menu position="top-start" width={360} opened={opened} onChange={setOpened}>
      <Menu.Target>
        <IconButton label={msg("引用")}>
          <IconAt size={16} />
        </IconButton>
      </Menu.Target>
      <Menu.Dropdown>
        <div className="px-1.5 pb-1.5">
          <TextInput
            size="xs"
            autoFocus
            aria-label={msg("引用文件或任务")}
            placeholder={msg("搜频道、文档、反馈、记忆、应用或任务")}
            value={q}
            onChange={(e) => setQ(e.currentTarget.value)}
          />
        </div>
        <div className="max-h-[360px] overflow-y-auto">
          {items.length === 0 && <Menu.Item disabled>{msg("没有匹配项")}</Menu.Item>}
          {CANDIDATE_KINDS.map((kind) => {
            const group = items.filter((item) => item.kind === kind);
            if (group.length === 0) return null;
            return (
              <div key={kind}>
                <Menu.Label>{candidateKindLabel(kind)}</Menu.Label>
                {group.map((item) => (
                  <Menu.Item
                    key={`${kind}:${item.ref}`}
                    leftSection={icon(item)}
                    onClick={() => onPick(item.ref)}
                  >
                    <span
                      className={
                        kind === "file"
                          ? "block min-w-0 truncate font-mono text-[11.5px]"
                          : "block min-w-0 truncate"
                      }
                    >
                      {item.label}
                    </span>
                  </Menu.Item>
                ))}
              </div>
            );
          })}
        </div>
      </Menu.Dropdown>
    </Menu>
  );
}
