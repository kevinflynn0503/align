import { Modal, TextInput } from "@mantine/core";
import { useState } from "react";

import { msg } from "../lib/i18n.js";
import { useStore } from "../store.js";

import { ProjectTemplatePicker } from "./project-template-picker.js";
import { useProjectTemplates } from "../store.js";

import { Button } from "./primitives.js";

/*
 * Opening a repository (32 §9), shared by the 欢迎 screen and the project
 * switcher in the sidebar: pick a folder, recover from a folder that is not a
 * repository yet, or clone one. The switcher shows the clone form in a modal,
 * the welcome screen expands it in place; both fill the same two fields.
 */

/**
 * Picking a directory that turns out not to be a repository is the common
 * accident (33 §7 A3), so the offer to `git init` it is part of the same
 * flow rather than an error the person has to recover from themselves.
 */
export function useOpenRepo() {
  const s = useStore();
  const templates = useProjectTemplates();
  const [plain, setPlain] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [retryDirectory, setRetryDirectory] = useState<string | null>(null);
  const open = async (dir: string, selectedTemplate = "") => {
    setOpening(true);
    setError(null);
    setRetryDirectory(dir);
    try {
      const picked = await s.openPickedProject(
        selectedTemplate ? { templateId: selectedTemplate } : undefined,
        dir,
      );
      setPlain(picked?.failed ? picked.dir : null);
      setCandidate(null);
      setRetryDirectory(null);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setOpening(false);
    }
  };
  const openPath = (dir: string, configureTemplate = false) => {
    setTemplateId("");
    setError(null);
    if (configureTemplate) setCandidate(dir);
    else void open(dir);
  };
  const pick = async (configureTemplate = false) => {
    const dir = await s.pickDirectory();
    if (dir) openPath(dir, configureTemplate);
  };
  const templateDialog = (
    <>
      <Modal opened={Boolean(candidate)} onClose={() => setCandidate(null)} title={msg("项目模板")}>
        <ProjectTemplatePicker value={templateId} onChange={setTemplateId} />
        {error && (
          <p role="alert" className="text-red">
            {error}
          </p>
        )}
        <Button
          className="mt-4"
          disabled={
            opening ||
            !templates.data ||
            (Boolean(templateId) && !templates.data.some((entry) => entry.id === templateId))
          }
          onClick={() => candidate && void open(candidate, templateId)}
        >
          {msg("打开")}
        </Button>
      </Modal>
      <Modal
        opened={!candidate && Boolean(error)}
        onClose={() => setError(null)}
        title={msg("打开仓库失败")}
      >
        <p role="alert" className="break-words text-[12px] text-red">
          {error}
        </p>
        <Button
          className="mt-4"
          disabled={opening || !retryDirectory}
          onClick={() => retryDirectory && void open(retryDirectory, templateId)}
        >
          {msg("重试")}
        </Button>
      </Modal>
    </>
  );
  return {
    plain,
    opening,
    pick,
    openPath,
    templateDialog,
    templateOptions: templateId ? { templateId } : undefined,
    dismiss: () => setPlain(null),
  };
}

/** "这个目录不是 git 仓库" — one sentence and the one button that fixes it. */
export function InitOffer({ dir, onInit }: { dir: string; onInit: () => void }) {
  return (
    <div className="flex w-full items-center gap-3 rounded-xl border border-line-1 bg-panel px-3.5 py-3 text-left">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-medium">{msg("这个目录还不是 git 仓库")}</p>
        <p className="truncate font-mono text-[11px] text-text-3">{dir}</p>
      </div>
      <Button variant="primary" size="xs" className="shrink-0" onClick={onInit}>
        {msg("初始化 git 仓库")}
      </Button>
    </div>
  );
}

/** URL plus a target directory; the clone lands under it and is opened (33 §7 A4). */
export function CloneFields({
  onDone,
  autoFocus,
}: {
  onDone: () => void;
  autoFocus?: boolean | undefined;
}) {
  const s = useStore();
  const [templateId, setTemplateId] = useState("");
  const templates = useProjectTemplates();
  const [url, setUrl] = useState("");
  const [dir, setDir] = useState("");
  const ready = Boolean(
    url.trim() &&
    dir.trim() &&
    (!templateId || templates.data?.some((entry) => entry.id === templateId)),
  );
  const submit = () => {
    if (!ready) return;
    s.cloneAndOpenProject(url.trim(), dir.trim(), templateId ? { templateId } : undefined);
    onDone();
  };
  const mono = { input: { fontFamily: "var(--font-mono)", fontSize: 12 } };
  return (
    <div className="flex flex-col gap-3">
      <details className="text-[12px] text-text-3">
        <summary className="min-w-0 cursor-pointer truncate">{msg("项目模板（高级）")}</summary>
        <div className="mt-3">
          <ProjectTemplatePicker value={templateId} onChange={setTemplateId} />
        </div>
      </details>
      <TextInput
        autoFocus={autoFocus}
        label={msg("仓库地址")}
        placeholder="git@github.com:owner/repo.git"
        value={url}
        onChange={(e) => setUrl(e.currentTarget.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        styles={mono}
      />
      <div className="flex items-end gap-2">
        <TextInput
          className="min-w-0 flex-1"
          label={msg("克隆到")}
          placeholder="/Users/me/code"
          value={dir}
          onChange={(e) => setDir(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          styles={mono}
        />
        {s.canPickDirectory && (
          <Button
            variant="secondary"
            className="shrink-0"
            onClick={() => void s.pickDirectory().then((d) => d && setDir(d))}
          >
            {msg("选择目录…")}
          </Button>
        )}
      </div>
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          {msg("取消")}
        </Button>
        <Button variant="primary" disabled={!ready} onClick={submit}>
          {msg("克隆并打开")}
        </Button>
      </div>
    </div>
  );
}

/** The switcher's version of the same form. */
export function CloneDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size={520}
      radius="lg"
      padding={0}
      withCloseButton={false}
    >
      <div className="px-5 pb-4 pt-4">
        <p className="text-[13.5px] font-semibold">{msg("从地址克隆")}</p>
        <p className="mb-3 mt-1 text-[12px] text-text-3">
          {msg("支持 GitHub 的 https 或 ssh 地址；克隆完成后直接打开。")}
        </p>
        <CloneFields autoFocus onDone={onClose} />
      </div>
    </Modal>
  );
}
