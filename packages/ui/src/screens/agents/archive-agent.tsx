import { Select } from "@mantine/core";
import { useState } from "react";

import { ConfirmModal } from "../../components/confirm-modal.js";
import type { Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import { agentOperationError } from "./operations.js";

const NONE = "__none__";

/**
 * The one confirmation for archiving an Agent. Archiving the project's
 * coordinator needs an answer first: who takes over, or that nobody does and
 * the workbench shows its "not set up" strip. The successor is saved before
 * the archive so the project never points at an archived Agent.
 */
export function ArchiveAgentModal({
  agent,
  onClose,
  onArchived,
}: {
  agent: Agent | null;
  onClose: () => void;
  onArchived?: () => void;
}) {
  const s = useStore();
  const [successor, setSuccessor] = useState<string | null>(null);
  const isCoordinator = agent !== null && agent.id === s.project?.coordinatorId;
  const candidates = s.agents.filter((a) => !a.archived && a.id !== agent?.id);
  const mustChoose = isCoordinator && candidates.length > 0;
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setSuccessor(null);
    setError(null);
    onClose();
  };
  /** Resolves `false` to keep the dialog open with the reason in it. */
  const archive = async (): Promise<boolean> => {
    if (!agent) return false;
    setError(null);
    try {
      if (
        isCoordinator &&
        !(await s.updateProject({ coordinatorId: successor === NONE ? null : successor }))
      )
        throw new Error(s.lastError ?? msg("操作失败"));
      await s.updateAgent(agent.id, { archived: true });
      setSuccessor(null);
      onArchived?.();
      return true;
    } catch (cause) {
      setError(agentOperationError(cause));
      return false;
    }
  };
  return (
    <ConfirmModal
      opened={agent !== null}
      title={msg("归档智能体")}
      confirmLabel={msg("确认归档")}
      confirmDisabled={mustChoose && successor === null}
      error={error}
      onConfirm={archive}
      onClose={close}
    >
      <p>
        {msg(
          "将归档「{0}」。配置与历史记录会保留；如果还有执行中的工作，请先在详情中停止。",
          agent?.name ?? "",
        )}
      </p>
      {isCoordinator && mustChoose && (
        <>
          <p>{msg("它是这个项目的总负责，请先选择接任者。")}</p>
          <Select
            aria-label={msg("接任总负责")}
            placeholder={msg("选择接任者")}
            value={successor}
            onChange={setSuccessor}
            allowDeselect={false}
            data={[
              ...candidates.map((a) => ({ value: a.id, label: a.name })),
              { value: NONE, label: msg("不指定，项目暂时没有总负责") },
            ]}
          />
        </>
      )}
      {isCoordinator && !mustChoose && (
        <p>
          {msg(
            "它是这个项目的总负责，归档后项目没有总负责，项目总览会提示「这个项目还没有搭好」。",
          )}
        </p>
      )}
    </ConfirmModal>
  );
}
