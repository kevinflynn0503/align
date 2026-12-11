import type { AgentAvatarConfig } from "@align/contracts";
import { Select, Textarea, TextInput } from "@mantine/core";
import { msg } from "../../lib/i18n.js";

export interface AgentIdentityDraft {
  name: string;
  description: string;
  avatar: AgentAvatarConfig | null;
}
export function AgentIdentityFields({
  value,
  change,
}: {
  value: AgentIdentityDraft;
  change: (patch: Partial<AgentIdentityDraft>) => void;
}) {
  return (
    <div className="space-y-5">
      <TextInput
        label={msg("名字")}
        value={value.name}
        onChange={(event) => change({ name: event.currentTarget.value })}
        placeholder={msg("例如 Ada")}
      />
      <Textarea
        label={msg("简介")}
        value={value.description}
        onChange={(event) => change({ description: event.currentTarget.value })}
        maxLength={2000}
        autosize
        minRows={3}
        placeholder={msg("用一两句话介绍它负责什么、擅长什么。")}
      />
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Select
          label={msg("头像")}
          value={value.avatar?.kind ?? "default"}
          allowDeselect={false}
          data={[
            { value: "default", label: msg("默认头像") },
            { value: "initials", label: msg("文字头像") },
            { value: "emoji", label: msg("表情头像") },
          ]}
          onChange={(kind) =>
            change({
              avatar:
                kind === "initials"
                  ? {
                      kind,
                      value:
                        Array.from(value.name.replace(/[^\p{L}\p{N}]/gu, ""))
                          .slice(0, 2)
                          .join("") || "A",
                    }
                  : kind === "emoji"
                    ? { kind, value: "✨" }
                    : null,
            })
          }
        />
        {value.avatar && (
          <TextInput
            label={value.avatar.kind === "emoji" ? msg("表情") : msg("头像文字")}
            value={value.avatar.value}
            onChange={(event) =>
              change({ avatar: { kind: value.avatar!.kind, value: event.currentTarget.value } })
            }
            description={
              value.avatar.kind === "emoji"
                ? msg("使用一个表情。")
                : msg("使用 1–3 个字母、汉字或数字。")
            }
          />
        )}
      </div>
    </div>
  );
}
