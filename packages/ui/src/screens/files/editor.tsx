import { AnimatePresence, motion } from "motion/react";
import { type KeyboardEvent, useEffect, useState } from "react";

import { Button } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";

import type { FileSave } from "./save.js";

/*
 * The source editor: YAML, JSON, CSV and code, edited as the text they are.
 * Markdown does not come through here — it has one editable surface of its
 * own — so this is a textarea with an explicit save, which is what a
 * configuration file wants: nothing is written until someone says so.
 */

export function Editor({ path, content, save }: { path: string; content: string; save: FileSave }) {
  const [draft, setDraft] = useState(content);
  useEffect(() => setDraft(content), [content]);
  const dirty = draft !== content;

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (dirty) save.saveNow(draft);
    }
  };

  return (
    <div className="flex min-h-0 flex-col">
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        spellCheck={false}
        aria-label={msg("编辑 {0}", path.split("/").pop() ?? path)}
        className="min-h-[60vh] w-full resize-none bg-transparent font-mono text-[12.5px] leading-[1.7] outline-none"
      />
      <AnimatePresence>
        {dirty && (
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="sticky bottom-0 flex items-center gap-2 border-t border-line-1 bg-panel py-3"
          >
            <span className="text-[12px] text-text-3">{msg("有未保存的修改")}</span>
            <span className="flex-1" />
            <Button variant="ghost" size="xs" onClick={() => setDraft(content)}>
              {msg("放弃")}
            </Button>
            <Button variant="primary" size="xs" onClick={() => save.saveNow(draft)}>
              {msg("保存")}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
