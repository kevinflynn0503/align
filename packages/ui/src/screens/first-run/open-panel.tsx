import { TextInput } from "@mantine/core";
import { IconBrandGit, IconFolder, IconFolderOpen, IconTemplate } from "@tabler/icons-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import { CloneFields, InitOffer, useOpenRepo } from "../../components/open-repo.js";
import { Button } from "../../components/primitives.js";
import type { RecentProject } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { useStore, useSuggestedRepositories } from "../../store.js";
import { Group, GroupRow } from "../onboarding/step-shell.js";

/*
 * The right column of 欢迎: the two ways into a repository, what went wrong if
 * the folder was not one, and the repositories opened before. Nothing here
 * needs a project — this is the only screen that runs without one.
 */

const RISE = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4 },
  transition: { duration: 0.22, ease: [0.2, 0.7, 0.2, 1] },
} as const;

export function OpenPanel() {
  const s = useStore();
  const [cloning, setCloning] = useState(false);
  const [path, setPath] = useState("");
  const { plain, pick, opening, dismiss, templateDialog, templateOptions, openPath } =
    useOpenRepo();
  const suggested = useSuggestedRepositories();
  return (
    <div className="flex flex-col gap-5">
      {templateDialog}
      {suggested.length > 0 && (
        <motion.section className="flex flex-col gap-2" {...RISE}>
          <h2 className="px-1 text-[12px] text-text-3">{msg("你最近用 AI 打开过的仓库")}</h2>
          <Group>
            {suggested.map((repo) => (
              <GroupRow
                key={repo.repoRoot}
                tile={<IconFolder size={15} />}
                title={repo.name}
                note={<span className="font-mono text-[10.5px]">{repo.repoRoot}</span>}
                label={repo.name}
                onClick={() => s.openProject(repo.repoRoot)}
                trailing={<span className="text-[11px] text-text-3">{repo.used}</span>}
              />
            ))}
          </Group>
        </motion.section>
      )}
      {!s.canPickDirectory && (
        <form
          className="flex min-w-0 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (path.trim()) openPath(path.trim());
          }}
        >
          <TextInput
            className="min-w-0 flex-1"
            aria-label={msg("仓库路径")}
            placeholder="/path/to/repo"
            value={path}
            onChange={(e) => setPath(e.currentTarget.value)}
            styles={{ input: { fontFamily: "var(--font-mono)", fontSize: 12 } }}
          />
          <Button variant="primary" type="submit" disabled={!path.trim()}>
            {msg("打开")}
          </Button>
        </form>
      )}
      <div className="flex flex-col gap-3 rounded-xl bg-panel p-4">
        {s.canPickDirectory && (
          <Button
            variant="primary"
            size="md"
            fullWidth
            aria-label={msg("打开仓库…")}
            leftSection={<IconFolderOpen size={16} />}
            disabled={opening}
            onClick={() => void pick()}
          >
            {msg("打开本地仓库")}
          </Button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            size="sm"
            aria-label={msg("从地址克隆…")}
            aria-expanded={cloning}
            leftSection={<IconBrandGit size={14} />}
            onClick={() => setCloning((v) => !v)}
          >
            {msg("从地址克隆")}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label={msg("使用项目模板打开…")}
            leftSection={<IconTemplate size={14} />}
            disabled={opening || (!s.canPickDirectory && !path.trim())}
            onClick={() => (s.canPickDirectory ? void pick(true) : openPath(path.trim(), true))}
          >
            {msg("新建空项目")}
          </Button>
        </div>
        <AnimatePresence initial={false}>
          {cloning && (
            <motion.div key="clone" className="border-t border-line-1 pt-3" {...RISE}>
              <CloneFields autoFocus onDone={() => setCloning(false)} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {s.recents.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-[12px] text-text-3">{msg("最近打开")}</h2>
          <Group>
            {s.recents.map((r: RecentProject) => (
              <GroupRow
                key={r.root}
                tile={<IconFolder size={15} />}
                title={r.name}
                note={<span className="font-mono text-[10.5px]">{r.root}</span>}
                label={r.name}
                onClick={() => s.openProject(r.root)}
                trailing={<span className="text-[11px] text-text-3">{r.opened}</span>}
              />
            ))}
          </Group>
        </section>
      )}

      {plain && (
        <InitOffer
          dir={plain}
          onInit={() => {
            s.initAndOpenProject(plain, templateOptions);
            dismiss();
          }}
        />
      )}
    </div>
  );
}
