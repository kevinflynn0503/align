// Feature composition references Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7
// packages/views/skills/components/file-tree.tsx; independently rendered with Align primitives.
import { useState } from "react";
import { IconChevronDown, IconChevronRight, IconFile, IconFolder } from "@tabler/icons-react";
import { msg } from "../../lib/i18n.js";
interface Node {
  name: string;
  path: string;
  file: boolean;
  children: Map<string, Node>;
}
function Branch({
  node,
  selected,
  onSelect,
}: {
  node: Node;
  selected: string;
  onSelect: (path: string) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <li
      role="treeitem"
      aria-expanded={node.file ? undefined : open}
      aria-selected={node.file ? selected === node.path : undefined}
    >
      <button
        type="button"
        onClick={() => (node.file ? onSelect(node.path) : setOpen(!open))}
        className={`flex h-[var(--row)] w-full min-w-0 items-center gap-1 rounded-md px-2 text-left text-xs ${node.file && selected === node.path ? "bg-tint-purple" : "hover:bg-hover"}`}
        title={node.path}
      >
        {node.file ? (
          <IconFile size={14} className="shrink-0" />
        ) : (
          <>
            {open ? (
              <IconChevronDown size={12} className="shrink-0" />
            ) : (
              <IconChevronRight size={12} className="shrink-0" />
            )}
            <IconFolder size={14} className="shrink-0" />
          </>
        )}
        <span className="min-w-0 truncate">{node.name}</span>
      </button>
      {!node.file && open && (
        <ul role="group" className="pl-3">
          {[...node.children.values()]
            .sort((a, b) => Number(a.file) - Number(b.file) || a.name.localeCompare(b.name))
            .map((child) => (
              <Branch key={child.path} node={child} selected={selected} onSelect={onSelect} />
            ))}
        </ul>
      )}
    </li>
  );
}
export function SkillFileTree({
  paths,
  selected,
  onSelect,
}: {
  paths: readonly string[];
  selected: string;
  onSelect: (path: string) => void;
}) {
  const root: Node = { name: "", path: "", file: false, children: new Map() };
  for (const path of paths) {
    let node = root;
    const parts = path.split("/");
    parts.forEach((name, index) => {
      const key = parts.slice(0, index + 1).join("/");
      if (!node.children.has(name))
        node.children.set(name, {
          name,
          path: key,
          file: index === parts.length - 1,
          children: new Map(),
        });
      node = node.children.get(name)!;
    });
  }
  return (
    <ul role="tree" aria-label={msg("Skill 文件树")} className="min-w-0">
      {[...root.children.values()]
        .sort(
          (a, b) =>
            Number(b.path === "SKILL.md") - Number(a.path === "SKILL.md") ||
            Number(a.file) - Number(b.file) ||
            a.name.localeCompare(b.name),
        )
        .map((node) => (
          <Branch key={node.path} node={node} selected={selected} onSelect={onSelect} />
        ))}
    </ul>
  );
}
