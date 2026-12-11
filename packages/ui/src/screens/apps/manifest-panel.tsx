import type { PersonalAppView } from "@align/contracts";
import type { ReactNode } from "react";

import { Chip, Text } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";

const permissionLabel = (permission: string): string =>
  ({
    "read-work": msg("读取工作"),
    "write-work": msg("创建任务"),
    storage: msg("私有存储"),
    network: msg("网络请求"),
  })[permission] ?? permission;

const slotLabel = (slot: string): string =>
  ({
    "channel-pinned-tab": msg("频道顶栏"),
    "channel-inspector": msg("频道侧栏"),
    "sidebar-personal-app": msg("左侧个人应用"),
    "global-page": msg("独立页面"),
  })[slot] ?? slot;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 border-b border-line-1 px-3 py-3">
      <Text tone={3} className="text-[11.5px] font-medium">
        {title}
      </Text>
      {children}
    </section>
  );
}

/**
 * What the app is allowed to do and where it shows up, read from its
 * manifest. Declared tools are listed as declarations only: no Agent can call
 * an app's tools yet, so they are not offered as capabilities.
 */
export function ManifestPanel({
  app,
  channelTitle,
}: {
  app: PersonalAppView;
  channelTitle: (id: string) => string;
}) {
  const none = (
    <Text tone={4} className="text-[12px]">
      {msg("无")}
    </Text>
  );
  return (
    <aside
      aria-label={msg("应用清单")}
      className="flex w-[260px] shrink-0 flex-col overflow-y-auto border-l border-line-1 bg-panel"
    >
      <Section title={msg("权限")}>
        <div className="flex flex-wrap gap-1">
          {app.manifest.permissions.length
            ? app.manifest.permissions.map((p) => <Chip key={p}>{permissionLabel(p)}</Chip>)
            : none}
        </div>
      </Section>
      <Section title={msg("出现位置")}>
        <div className="flex flex-wrap gap-1">
          {app.manifest.slots.map((slot) => (
            <Chip key={slot}>{slotLabel(slot)}</Chip>
          ))}
        </div>
      </Section>
      <Section title={msg("已固定到的频道")}>
        <div className="flex flex-wrap gap-1">
          {app.pinnedChannelIds.length
            ? app.pinnedChannelIds.map((id) => <Chip key={id}>{`#${channelTitle(id)}`}</Chip>)
            : none}
        </div>
      </Section>
      <Section title={msg("声明的工具")}>
        {app.manifest.tools?.length ? (
          <>
            {app.manifest.tools.map((tool) => (
              <div key={tool.name} className="flex min-w-0 flex-col">
                <Text mono className="min-w-0 text-[12px]">
                  {tool.name}
                </Text>
                <Text tone={3} line={2} className="text-[11.5px]">
                  {tool.description}
                </Text>
              </div>
            ))}
            <Text tone={4} line={2} className="text-[11.5px]">
              {msg("仅为声明，Agent 目前还不能调用应用的工具")}
            </Text>
          </>
        ) : (
          none
        )}
      </Section>
    </aside>
  );
}
