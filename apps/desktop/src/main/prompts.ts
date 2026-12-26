import { app, dialog, type BrowserWindow } from "electron";

import type { LeaveKind } from "./unload-guard.js";

/*
 * The few native dialogs the shell shows itself. They speak the language the window shows: the
 * renderer puts it on `<html lang>`; before a window exists, the system language decides.
 */

export type DialogLanguage = "zh" | "en";

export function systemLanguage(): DialogLanguage {
  const preferred = app.getPreferredSystemLanguages()[0] ?? app.getLocale();
  return preferred.toLowerCase().startsWith("zh") ? "zh" : "en";
}

export async function windowLanguage(win: BrowserWindow | null): Promise<DialogLanguage> {
  if (!win || win.isDestroyed()) return systemLanguage();
  const lang = await Promise.race([
    win.webContents.executeJavaScript("document.documentElement.lang", true).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
  ]);
  if (typeof lang !== "string" || !lang) return systemLanguage();
  return lang.toLowerCase().startsWith("zh") ? "zh" : "en";
}

const TEXT = {
  zh: {
    unsaved: {
      update: "有未保存的更改，仍要重启以更新吗？",
      quit: "有未保存的更改，仍要退出 Align 吗？",
      close: "有未保存的更改，仍要关闭这个窗口吗？",
    },
    unsavedDetail: "页面上还有没保存的内容，继续会丢失这些更改。留下来可以先保存，再重试。",
    leave: { update: "放弃更改并重启", quit: "放弃更改并退出", close: "放弃更改并关闭" },
    stay: "留下",
    liveRuns: (n: number) => `还有 ${n} 个任务正在运行`,
    liveRunsDetail:
      "重启后这些任务会在当前的后台服务上继续运行，不会被停止。它们全部结束后，后台服务会自动切换到新版本。",
    restartNow: "现在重启",
    later: "稍后",
    move: "要把 Align 移到“应用程序”文件夹吗？",
    moveDetail: "Align 现在从安装映像或临时位置运行，这样无法自动更新。移动后 Align 会重新打开。",
    moveYes: "移到“应用程序”",
    moveNo: "暂不",
  },
  en: {
    unsaved: {
      update: "You have unsaved changes. Restart to update anyway?",
      quit: "You have unsaved changes. Quit Align anyway?",
      close: "You have unsaved changes. Close this window anyway?",
    },
    unsavedDetail:
      "A page still has content that is not saved; continuing discards it. Stay to save first, then try again.",
    leave: { update: "Discard and Restart", quit: "Discard and Quit", close: "Discard and Close" },
    stay: "Stay",
    liveRuns: (n: number) => `${n} ${n === 1 ? "task is" : "tasks are"} still running`,
    liveRunsDetail:
      "After the restart they keep running on the current background service and are not stopped. When they have all finished, the background service switches to the new version.",
    restartNow: "Restart Now",
    later: "Later",
    move: "Move Align to the Applications folder?",
    moveDetail:
      "Align is running from the disk image or a temporary location, where it cannot update itself. Align reopens after the move.",
    moveYes: "Move to Applications",
    moveNo: "Not Now",
  },
} as const;

async function ask(
  win: BrowserWindow | null,
  options: Electron.MessageBoxOptions,
): Promise<number> {
  const result =
    win && !win.isDestroyed()
      ? await dialog.showMessageBox(win, options)
      : await dialog.showMessageBox(options);
  return result.response;
}

/** True when the person chose to leave and lose the unsaved content. */
export async function confirmLeaveUnsaved(
  win: BrowserWindow | null,
  kind: LeaveKind,
): Promise<boolean> {
  const t = TEXT[await windowLanguage(win)];
  const response = await ask(win, {
    type: "warning",
    message: t.unsaved[kind],
    detail: t.unsavedDetail,
    buttons: [t.stay, t.leave[kind]],
    defaultId: 0,
    cancelId: 0,
  });
  return response === 1;
}

/** True when the person wants to restart now although Runs are live. */
export async function confirmRestartWithRuns(
  win: BrowserWindow | null,
  liveRuns: number,
): Promise<boolean> {
  const t = TEXT[await windowLanguage(win)];
  const response = await ask(win, {
    type: "info",
    message: t.liveRuns(liveRuns),
    detail: t.liveRunsDetail,
    buttons: [t.restartNow, t.later],
    defaultId: 0,
    cancelId: 1,
  });
  return response === 0;
}

export async function confirmMoveToApplications(): Promise<boolean> {
  const t = TEXT[systemLanguage()];
  const response = await ask(null, {
    type: "question",
    message: t.move,
    detail: t.moveDetail,
    buttons: [t.moveYes, t.moveNo],
    defaultId: 0,
    cancelId: 1,
  });
  return response === 0;
}
