import { toUsage } from "../../host/vm.js";
import { currentLang, msg } from "../../lib/i18n.js";
import { flushOnboardingDrafts } from "../onboarding.js";
import type { ActionCtx, Actions } from "../types.js";
import { modeAfterOpen } from "./window-mode.js";

type FileActions = Pick<
  Actions,
  | "writeFile"
  | "readFile"
  | "readContextAsset"
  | "addAnnotation"
  | "removeAnnotation"
  | "annotationToTask"
  | "pickDirectory"
  | "openPickedProject"
  | "initAndOpenProject"
  | "cloneAndOpenProject"
  | "openProjectWindow"
  | "forgetProject"
  | "workspaceUsage"
  | "cleanWorkspaces"
  | "restoreWorkspace"
>;

/** Writing a file, the margin notes that hang off one, and the repository itself (32 §9). */
export function fileActions(ctx: ActionCtx): FileActions {
  const { host, client, switchProject, data, patch, run, toast } = ctx;
  return {
    readFile: (path) => host.readFile(path, data.project?.repoRoot),
    readContextAsset: (path) => host.readContextAsset(path, data.project?.repoRoot),
    // No toast: a document editor saves continuously, and the file screen's
    // own header is where "saved" is said (32 §12, 文件屏).
    writeFile: async (path, content, expectedContent) => {
      let failure: { error: unknown } | undefined;
      await run(async () => {
        try {
          // The fourth argument is the whole conflict story: without it the
          // Host's registered-file write lock has nothing to compare and a
          // competing Agent edit is lost silently instead of refused
          // (FILE_CONTENT_CONFLICT).
          await host.writeFile(path, content, data.project?.repoRoot, expectedContent);
          await client.invalidateQueries({ queryKey: ["files"] });
        } catch (error) {
          failure = { error };
          throw error;
        }
      });
      // run reports errors to the screen; callers still need the failed receipt.
      if (failure) throw failure.error;
    },
    addAnnotation: (file, quote, comment) =>
      void run(() =>
        host.saveAnnotation({ path: file, quote, comment, author: "human", taskId: null }),
      ),
    removeAnnotation: (id) => void run(() => host.deleteAnnotation(id)),
    annotationToTask: (id) => {
      const a = data.annotations.find((x) => x.id === id);
      if (!a) return;
      const path = a.file.split("#")[0];
      const ownerId = data.contextResources.find((resource) => resource.path === path)?.ownerId;
      // Registered ownership is authoritative; unowned/missing resources use the project root.
      const node =
        data.nodes.find((n) => n.id === ownerId)?.id ??
        data.tasks.find((task) => task.id === ownerId)?.id ??
        data.nodes.find((n) => !n.parent)?.id ??
        null;
      patch({
        newTaskOpen: true,
        newTaskNode: node,
        newTaskDraft: `${a.comment}\n\n> ${a.quote}\n— ${a.file}`,
        newTaskFrom: id,
      });
    },
    pickDirectory: async () => {
      if (!host.pickDirectory) {
        toast(msg("浏览器里没有目录选择器；在桌面端打开"));
        return null;
      }
      return host.pickDirectory();
    },
    openPickedProject: async (options, directory) => {
      if (!directory && !host.pickDirectory) {
        toast(msg("浏览器里没有目录选择器；在桌面端打开"));
        return null;
      }
      const dir = directory ?? (await host.pickDirectory!());
      if (!dir) return null;
      await flushOnboardingDrafts(host, data.project?.repoRoot ?? null);
      const entered = modeAfterOpen(ctx);
      return switchProject(() =>
        host.openProject(dir, { ...options, language: currentLang() }),
      ).then(
        (opened) => {
          entered(opened, dir);
          return { dir, failed: false };
        },
        (error: unknown) => {
          if (/git/i.test(String(error))) return { dir, failed: true };
          throw error;
        },
      );
    },
    initAndOpenProject: (dir, options) => {
      if (!host.initRepository) return toast(msg("这个版本不能初始化仓库"));
      void run(async () => {
        await host.initRepository!(dir);
        await flushOnboardingDrafts(host, data.project?.repoRoot ?? null);
        const entered = modeAfterOpen(ctx);
        entered(
          await switchProject(() => host.openProject(dir, { ...options, language: currentLang() })),
          dir,
        );
      });
    },
    cloneAndOpenProject: (url, dir, options) => {
      if (!host.cloneRepository) return toast(msg("这个版本不能克隆仓库"));
      void run(async () => {
        const root = await host.cloneRepository!(url, dir);
        await flushOnboardingDrafts(host, data.project?.repoRoot ?? null);
        const entered = modeAfterOpen(ctx);
        entered(
          await switchProject(() =>
            host.openProject(root, { ...options, language: currentLang() }),
          ),
          root,
        );
      });
    },
    forgetProject: async (root) => {
      if (!host.forgetProject) {
        toast(msg("这个版本不能移除项目"));
        return false;
      }
      let forgotten = false;
      await run(async () => {
        if (root === data.project?.repoRoot) await flushOnboardingDrafts(host, root);
        await host.forgetProject!(root);
        // Forgetting the open project leaves the window with none; nothing stale stays stored.
        if (root === data.project?.repoRoot) patch({ storedMode: "workbench" });
        await client.invalidateQueries();
        forgotten = true;
      });
      return forgotten;
    },
    openProjectWindow: (root) => {
      if (!host.openProjectWindow) return toast(msg("只有桌面端能开新窗口"));
      // Each desktop window owns a Host session, so the new window opens this
      // repository without moving any existing window (32 §9).
      void run(() => host.openProjectWindow!(root));
    },
    workspaceUsage: async () => {
      if (!host.workspaceUsage) return null;
      return toUsage(await host.workspaceUsage(data.project?.repoRoot));
    },
    cleanWorkspaces: async () => {
      if (!host.cleanWorkspaces) return toast(msg("这个版本不能清理工作区"));
      await run(async () => {
        try {
          const { removed, retained, warnings } = await host.cleanWorkspaces!(
            data.project?.repoRoot,
          );
          const actual = await host.workspaceUsage?.(data.project?.repoRoot);
          if (
            actual?.worktrees.some(
              (workspace) => removed.includes(workspace.path) && workspace.state !== "missing",
            )
          )
            throw new Error(msg("清理后的目录状态发生变化，请核对当前列表。"));
          if (warnings?.length)
            toast(msg("已移除 {0} 个目录，部分分支仍保留，请核对。", removed.length));
          else
            toast(msg("已清理 {0} 个工作区，保留 {1} 个。", removed.length, retained?.length ?? 0));
        } finally {
          await client.invalidateQueries({ queryKey: ["workspaces"] });
          await client.invalidateQueries({ queryKey: ["workspace-usage"] });
        }
      });
    },
    restoreWorkspace: async (workspaceId, expectedCommit) => {
      let restored = false;
      await run(async () => {
        const root = data.project?.repoRoot;
        if (!root || !host.restoreWorkspace || !host.workspaceUsage)
          throw new Error(msg("这个 Host 暂不支持恢复工作区"));
        try {
          const receipt = await host.restoreWorkspace(workspaceId, expectedCommit, root);
          const actual = (await host.workspaceUsage(root)).worktrees.find(
            (w) => w.workspaceId === receipt.id,
          );
          if (
            !actual ||
            actual.commit !== expectedCommit ||
            actual.dirty ||
            actual.state === "missing" ||
            actual.state === "unavailable"
          )
            throw new Error(msg("恢复后的目录状态未能确认，请核对。"));
          restored = true;
        } finally {
          await client.invalidateQueries({ queryKey: ["workspaces"] });
          await client.invalidateQueries({ queryKey: ["workspace-usage"] });
        }
      });
      return restored;
    },
  };
}
