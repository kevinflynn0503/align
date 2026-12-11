import { Segment } from "../../components/primitives.js";
import { useDesktopSettings } from "../../lib/desktop.js";
import { type Lang, msg, useLang } from "../../lib/i18n.js";
import { type ThemeMode, useThemeMode } from "../../lib/theme-mode.js";

const THEMES: ThemeMode[] = ["system", "light", "dark"];
const THEME_LABEL: { [K in ThemeMode]: string } = {
  system: "跟随系统",
  light: "浅色",
  dark: "深色",
};
const LANGS: { value: Lang; label: string }[] = [
  { value: "zh", label: "中文" },
  { value: "en", label: "English" },
];

const SWITCH: { value: "on" | "off"; label: string }[] = [
  { value: "on", label: "开" },
  { value: "off", label: "关" },
];

/** The 外观 rows; placed inside the settings screen's card by its owner. */
export function ThemeSetting() {
  const { mode, setMode } = useThemeMode();
  const { lang, setLang } = useLang();
  // Only the desktop shell can raise a native notification; in a browser this row is absent.
  const desktop = useDesktopSettings();
  return (
    <>
      <div className="flex items-center justify-between gap-6 py-3">
        <span className="min-w-0">
          <span className="block truncate">{msg("主题")}</span>
          <span className="block truncate text-[11.5px] text-text-3">
            {msg("立即应用并保存在这台电脑上")}
          </span>
        </span>
        <Segment
          value={mode}
          onChange={setMode}
          items={THEMES.map((v) => ({ value: v, label: msg(THEME_LABEL[v]) }))}
        />
      </div>
      <div className="flex items-center justify-between gap-6 py-3">
        <span className="min-w-0">
          <span className="block truncate">{msg("界面语言")}</span>
          <span className="block truncate text-[11.5px] text-text-3">
            {msg("立即更新所有页面；与 Agent 输出语言分开")}
          </span>
        </span>
        <Segment
          value={lang}
          onChange={setLang}
          items={LANGS.map((l) => ({ value: l.value, label: msg(l.label) }))}
        />
      </div>
      {desktop.settings && (
        <div className="flex items-center justify-between gap-6 py-3">
          <span className="min-w-0">
            <span className="truncate">{msg("系统通知")}</span>
            <span className="block truncate text-[12px] text-text-3">
              {msg("有事等你处理或有改动待审查时提醒你")}
            </span>
          </span>
          <Segment
            value={desktop.settings.notifications ? "on" : "off"}
            onChange={(v) => desktop.set({ notifications: v === "on" })}
            items={SWITCH.map((o) => ({ value: o.value, label: msg(o.label) }))}
          />
        </div>
      )}
    </>
  );
}
