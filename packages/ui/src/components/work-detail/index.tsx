import { Menu } from "@mantine/core";
import {
  IconChevronRight,
  IconCopy,
  IconDots,
  IconLayoutSidebarRight,
  IconLayoutSidebarRightCollapse,
  IconScissors,
  IconTerminal2,
  IconTrash,
  IconX,
  IconMaximize,
} from "@tabler/icons-react";

import { useState } from "react";

import { AssignCard } from "../../drawer/assign-card.js";
import { ConflictCard } from "../../drawer/conflict-card.js";
import { msg } from "../../lib/i18n.js";
import { useReviewOf, useStore } from "../../store.js";
import { useViewScroll, useViewState } from "../../store/view-state.js";
import { DeleteWorkModal } from "../confirm-modal.js";
import { IconButton } from "../primitives.js";

import { WorkAcceptance } from "./acceptance.js";
import { WorkActivity } from "./activity.js";
import { WorkBody } from "./body.js";
import { WorkChildren } from "./children.js";
import { WorkDependencies } from "./dependencies.js";
import { WorkProperties } from "./properties.js";
import { WorkReferences } from "./references.js";
import { TaskDecision } from "./task-decision.js";
import { WorkTitle } from "./title.js";
import { useWork, type Work, type WorkKind } from "./use-work.js";

/** All work records share this editable body and property column. Runs open separately. */
export type Pane = "detail" | "diff";

export function WorkDetail({ kind, id }: { kind: WorkKind; id: string }) {
  const s = useStore();
  const resolved = useWork(kind, id);
  const review = useReviewOf(resolved?.work.task?.runId);
  const [propsOpen, setPropsOpen] = useViewState("detail.properties", true);
  const scroll = useViewScroll(`detail:${kind}:${id}`);
  if (!resolved) return null;
  const { work, actions } = resolved;
  const changed = review ? review.files.length : null;
  const showChange = () => s.open({ kind: "task", id: work.id, tab: "detail", pane: "diff" });
  return (
    <>
      <DetailHeader work={work} propsOpen={propsOpen} onProps={() => setPropsOpen(!propsOpen)} />
      <div className="flex min-h-0 flex-1">
        <div
          {...scroll}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto pl-16 pr-6 pb-10 pt-7 sm:pr-10"
        >
          <div className="mx-auto w-full max-w-[720px]">
            <WorkTitle work={work} actions={actions} />
            <WorkDependencies work={work} />
            {work.task && (
              <div className="mt-4 empty:hidden">
                <AssignCard taskId={work.task.id} />
                <ConflictCard taskId={work.task.id} />
              </div>
            )}
            <WorkBody work={work} actions={actions} />
            <WorkAcceptance work={work} actions={actions} />
            <WorkChildren work={work} />
            <WorkReferences key={`${s.project?.repoRoot}:${work.id}`} work={work} />
            <WorkActivity work={work} />
          </div>
        </div>
        {propsOpen && (
          <WorkProperties
            work={work}
            actions={actions}
            changed={changed}
            onChangeView={showChange}
          />
        )}
      </div>
    </>
  );
}

/**
 * The top row: where the work hangs (each crumb opens that work), the panes a
 * task offers, and the decisions that belong to the whole work — hand it over,
 * stop it, run it again — with the rare ones behind ⋯.
 */
function DetailHeader({
  work,
  propsOpen,
  onProps,
}: {
  work: Work;
  propsOpen: boolean;
  onProps: () => void;
}) {
  const s = useStore();
  const [deleting, setDeleting] = useState(false);
  const t = work.task;
  const hasCoordinator =
    Boolean(s.project?.coordinatorId) ||
    s.agents.some((a) => !a.archived && a.role === "coordinator");
  const split = () => {
    s.go("chat");
    s.askCoordinator(
      t
        ? `把任务「${t.title}」拆成更小的可验证子任务。${t.acceptance}`
        : `为「${work.title}」拆解下一步任务：${work.body}`,
    );
  };
  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line-1 pl-4 pr-2">
        <nav
          aria-label={msg("所属")}
          className="flex min-w-0 flex-1 items-center gap-0.5 text-[12.5px]"
        >
          {work.crumbs.map((crumb) => (
            <span key={crumb.id} className="inline-flex min-w-0 shrink items-center gap-0.5">
              <button
                type="button"
                onClick={() =>
                  s.open(
                    crumb.kind === "task"
                      ? { kind: "task", id: crumb.id, tab: "detail" }
                      : { kind: "node", id: crumb.id },
                  )
                }
                title={crumb.title}
                className="inline-flex h-7 min-w-0 max-w-[180px] items-center rounded-md px-1.5 text-text-3 hover:bg-hover hover:text-text-1"
              >
                <span className="truncate">{crumb.title}</span>
              </button>
              <IconChevronRight size={13} className="shrink-0 text-text-4" />
            </span>
          ))}
          <span className="min-w-0 truncate px-1.5 font-medium text-text-1" title={work.title}>
            {work.title}
          </span>
        </nav>
        {t && <TaskDecision t={t} />}
        <Menu position="bottom-end" width={220}>
          <Menu.Target>
            <IconButton label={msg("更多")}>
              <IconDots size={16} />
            </IconButton>
          </Menu.Target>
          <Menu.Dropdown>
            {t && (
              <Menu.Item
                leftSection={<IconTerminal2 size={14} />}
                disabled={!t.runId || !t.branch}
                onClick={() => s.openTerminal(t.id)}
              >
                {msg("在终端打开工作区")}
              </Menu.Item>
            )}
            <Menu.Item
              leftSection={<IconScissors size={14} />}
              disabled={!hasCoordinator}
              onClick={split}
            >
              {t ? msg("让总负责拆解") : msg("让总负责拆解下一步")}
            </Menu.Item>
            <Menu.Item leftSection={<IconCopy size={14} />} onClick={() => s.copy(work.id)}>
              {msg("复制 {0}", "ID")}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item
              color="red"
              leftSection={<IconTrash size={14} />}
              disabled={work.node !== undefined && work.parentId === null}
              onClick={() => setDeleting(true)}
            >
              {t ? msg("删除任务") : msg("删除节点")}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
        <IconButton label={propsOpen ? msg("收起属性") : msg("展开属性")} onClick={onProps}>
          {propsOpen ? (
            <IconLayoutSidebarRightCollapse size={16} />
          ) : (
            <IconLayoutSidebarRight size={16} />
          )}
        </IconButton>
        {s.nav !== "detail" && (
          <IconButton
            label={msg("独立页面打开")}
            onClick={() =>
              s.open(
                work.task
                  ? { kind: "task", id: work.id, tab: "detail" }
                  : { kind: "node", id: work.id },
                { newTab: true },
              )
            }
          >
            <IconMaximize size={16} />
          </IconButton>
        )}
        <IconButton label={msg("关闭 · Esc")} onClick={s.close}>
          <IconX size={16} />
        </IconButton>
      </div>
      <DeleteWorkModal
        target={deleting ? { kind: t ? "task" : "node", id: work.id } : null}
        onClose={() => setDeleting(false)}
      />
    </>
  );
}
