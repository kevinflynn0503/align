import { MainMenu, Sidebar, WelcomeScreen } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  IconAppWindow,
  IconClick,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconDownload,
  IconForms,
  IconHelp,
  IconLayoutGridAdd,
  IconPhoto,
  IconTypography,
  IconUpload,
} from "@tabler/icons-react";
import { type RefObject, useRef, useState } from "react";

import { msg } from "../../../lib/i18n.js";

import { exportPrototype, importPrototype } from "./import.js";
import { insertPrototype, type PrototypePreset, prototypePresets } from "./presets.js";

export const PROTOTYPE_SIDEBAR = "align-prototype";

const ICONS = {
  desktop: IconDeviceDesktop,
  mobile: IconDeviceMobile,
  button: IconClick,
  input: IconForms,
  card: IconAppWindow,
  text: IconTypography,
};

export function PrototypeControls({
  api,
  ready,
  name,
  onExportImage,
}: {
  api: RefObject<ExcalidrawImperativeAPI | null>;
  ready: boolean;
  name: string;
  onExportImage: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const insert = (preset: PrototypePreset) => {
    if (ready && api.current) insertPrototype(api.current, preset);
  };
  const help = () =>
    api.current?.toggleSidebar({ name: PROTOTYPE_SIDEBAR, tab: "help", force: true });
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".excalidraw,.excalidraw.json,.json,application/json"
        className="hidden"
        aria-label={msg("导入原型文件")}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          const instance = api.current;
          if (!ready || !file || !instance) return;
          setError(null);
          try {
            await importPrototype(instance, file);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
            instance.toggleSidebar({ name: PROTOTYPE_SIDEBAR, tab: "components", force: true });
          }
        }}
      />
      <MainMenu>
        <MainMenu.Item
          icon={<IconLayoutGridAdd size={16} />}
          disabled={!ready}
          onSelect={() =>
            api.current?.toggleSidebar({ name: PROTOTYPE_SIDEBAR, tab: "components", force: true })
          }
        >
          {msg("插入原型组件")}
        </MainMenu.Item>
        <MainMenu.Item
          icon={<IconUpload size={16} />}
          disabled={!ready}
          onSelect={() => input.current?.click()}
        >
          {msg("导入到当前原型…")}
        </MainMenu.Item>
        <MainMenu.Item
          icon={<IconDownload size={16} />}
          disabled={!ready}
          onSelect={() => {
            if (api.current) exportPrototype(api.current, name);
          }}
        >
          {msg("导出原型文件")}
        </MainMenu.Item>
        <MainMenu.Item icon={<IconPhoto size={16} />} disabled={!ready} onSelect={onExportImage}>
          {msg("导出图片")}
        </MainMenu.Item>
        <MainMenu.Separator />
        <MainMenu.Item icon={<IconHelp size={16} />} onSelect={help}>
          {msg("原型使用帮助")}
        </MainMenu.Item>
        <MainMenu.DefaultItems.ClearCanvas />
        <MainMenu.Separator />
        <MainMenu.DefaultItems.ChangeCanvasBackground />
      </MainMenu>
      <WelcomeScreen>
        <WelcomeScreen.Center>
          <WelcomeScreen.Center.Heading>{msg("从页面开始画原型")}</WelcomeScreen.Center.Heading>
          <WelcomeScreen.Center.Menu>
            <WelcomeScreen.Center.MenuItem
              icon={<IconDeviceDesktop size={18} />}
              disabled={!ready}
              onSelect={() => insert("desktop")}
            >
              {msg("插入桌面页面")}
            </WelcomeScreen.Center.MenuItem>
            <WelcomeScreen.Center.MenuItem
              icon={<IconDeviceMobile size={18} />}
              disabled={!ready}
              onSelect={() => insert("mobile")}
            >
              {msg("插入手机页面")}
            </WelcomeScreen.Center.MenuItem>
            <WelcomeScreen.Center.MenuItem
              icon={<IconUpload size={18} />}
              disabled={!ready}
              onSelect={() => input.current?.click()}
            >
              {msg("导入到当前原型…")}
            </WelcomeScreen.Center.MenuItem>
          </WelcomeScreen.Center.Menu>
        </WelcomeScreen.Center>
      </WelcomeScreen>
      <Sidebar name={PROTOTYPE_SIDEBAR}>
        <Sidebar.Tabs>
          <Sidebar.Header>
            <Sidebar.TabTriggers>
              <Sidebar.TabTrigger tab="components">{msg("原型组件")}</Sidebar.TabTrigger>
              <Sidebar.TabTrigger tab="help">{msg("使用帮助")}</Sidebar.TabTrigger>
            </Sidebar.TabTriggers>
          </Sidebar.Header>
          <Sidebar.Tab tab="components">
            <div className="p-3">
              {error && (
                <p role="alert" className="mb-3 text-[12px] text-red">
                  {msg("导入失败：{0}", error)}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                {prototypePresets().map((preset) => {
                  const Icon = ICONS[preset.id];
                  return (
                    <button
                      type="button"
                      key={preset.id}
                      disabled={!ready}
                      aria-label={msg("插入{0}", preset.label)}
                      onClick={() => insert(preset.id)}
                      className="flex min-w-0 flex-col items-start gap-3 rounded-lg border border-line-1 bg-panel p-3 text-left text-text-1 hover:bg-hover"
                    >
                      <Icon size={24} stroke={1.5} aria-hidden="true" />
                      <span className="w-full min-w-0 truncate text-[12.5px]">{preset.label}</span>
                      <span className="w-full min-w-0 truncate text-[11px] text-text-3">
                        {preset.detail}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-4 text-[12px] leading-relaxed text-text-3">
                {msg("先插入页面，再添加控件。选中页面时，新控件会放进页面。")}
              </p>
            </div>
          </Sidebar.Tab>
          <Sidebar.Tab tab="help">
            <PrototypeHelp />
          </Sidebar.Tab>
        </Sidebar.Tabs>
      </Sidebar>
    </>
  );
}

function PrototypeHelp() {
  const shortcuts = [
    [msg("选择 / 移动"), "V / H"],
    [msg("矩形 / 文字"), "R / T"],
    [msg("撤销 / 重做"), "⌘/Ctrl Z / ⇧ Z"],
    [msg("组合 / 取消组合"), "⌘/Ctrl G / ⇧ G"],
    [msg("删除选中内容"), "Delete"],
  ];
  return (
    <div className="space-y-4 p-4 text-[12px] leading-relaxed text-text-2">
      <p>{msg("用页面、按钮、输入框和卡片表达布局；双击文字编辑，拖动图形调整位置和大小。")}</p>
      <p>
        {msg(
          "这些控件是可编辑图形，用于低保真原型。选中形状可设置页面跳转；演示只切换页面，不模拟表单提交。",
        )}
      </p>
      <p>{msg("可直接粘贴截图。导入会追加到当前原型；导出文件可以再次编辑，导出图片用于分享。")}</p>
      <dl className="space-y-1">
        {shortcuts.map(([label, keys]) => (
          <div key={label} className="flex h-[--row] items-center justify-between gap-3">
            <dt className="min-w-0 truncate">{label}</dt>
            <dd className="shrink-0 whitespace-nowrap font-mono text-[10px] text-text-3">{keys}</dd>
          </div>
        ))}
      </dl>
      <p className="text-text-3">Excalidraw · MIT</p>
    </div>
  );
}
