import { Checkbox, TextInput } from "@mantine/core";
import { useState } from "react";
import { msg } from "../lib/i18n.js";
import { useSkillCatalog } from "../store.js";
import { Button } from "./primitives.js";

export function SkillsCatalog({
  selected = [],
  onChange,
}: {
  selected?: readonly string[];
  onChange?: (paths: string[]) => void;
}) {
  const [path, setPath] = useState("");
  const [preview, setPreview] = useState<string[]>([]);
  const catalog = useSkillCatalog([...selected, ...preview]);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[12px] font-medium">{msg("Skill")}</span>
        <Button size="xs" variant="ghost" onClick={() => void catalog.refetch()}>
          {msg("刷新技能目录")}
        </Button>
      </div>
      {catalog.isPending && <p role="status">{msg("加载中…")}</p>}
      {catalog.error && (
        <p role="alert" className="text-red">
          {String(catalog.error)}
        </p>
      )}
      {catalog.data?.items.map((item) => {
        const checked = selected.some((path) => path === item.path || item.aliases.includes(path));
        const label =
          item.status === "ready"
            ? msg("可用")
            : item.status === "builtin"
              ? msg("内置")
              : item.status === "conflict"
                ? msg("名称冲突")
                : item.status === "missing"
                  ? msg("缺失")
                  : msg("失效");
        return (
          <div
            key={item.id}
            className="flex min-w-0 flex-col gap-1 rounded-md border border-line-1 p-2"
          >
            <div className="flex min-w-0 items-center gap-2">
              {onChange && item.status !== "builtin" ? (
                <Checkbox
                  title={checked ? msg("移除 {0}", item.name) : item.description}
                  label={item.name}
                  checked={checked}
                  disabled={!checked && item.status !== "ready"}
                  classNames={{ label: "truncate min-w-0", body: "min-w-0" }}
                  onChange={() =>
                    onChange(
                      checked
                        ? selected.filter(
                            (path) => path !== item.path && !item.aliases.includes(path),
                          )
                        : [...selected, item.path],
                    )
                  }
                />
              ) : (
                <span className="min-w-0 truncate text-[12px]">{item.name}</span>
              )}
              <span className="ml-auto shrink-0 whitespace-nowrap text-[11px] text-text-3">
                {label}
              </span>
            </div>
            <p className="text-[11.5px] leading-relaxed text-text-3">{item.description}</p>
            <p className="min-w-0 truncate text-[11px] text-text-3" title={item.path}>
              {item.path}
            </p>
            <p className="min-w-0 truncate text-[11px] text-text-3">
              {msg("来源：{0}", item.sources.join(" · "))}
            </p>
            {item.reason && <p className="text-[11px] text-red">{item.reason}</p>}
          </div>
        );
      })}
      {onChange && (
        <div className="flex min-w-0 items-center gap-2">
          <TextInput
            size="xs"
            className="min-w-0 flex-1"
            aria-label={msg("Skill 目录")}
            placeholder={msg("仓库内路径，例如 .agents/skills/ui-review")}
            value={path}
            onChange={(event) => setPath(event.currentTarget.value)}
          />
          <Button
            size="xs"
            disabled={!path.trim()}
            onClick={() => {
              setPreview([...preview, path.trim()]);
              setPath("");
            }}
          >
            {msg("浏览")}
          </Button>
        </div>
      )}
    </div>
  );
}
