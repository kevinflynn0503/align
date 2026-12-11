import { Modal } from "@mantine/core";
import { useState } from "react";

import type { Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";

import { AgentSetup } from "./setup.js";

export function AgentEditor({
  agent,
  duplicateSource,
  opened,
  onClose,
}: {
  agent: Agent | null;
  duplicateSource?: Agent;
  opened: boolean;
  onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <Modal
      opened={opened}
      onClose={() => !saving && onClose()}
      title={duplicateSource ? msg("复制智能体") : agent ? msg("编辑智能体") : msg("新建智能体")}
      centered
      radius="lg"
      size={680}
      closeOnEscape={!saving}
      closeOnClickOutside={!saving}
    >
      {duplicateSource && (
        <p className="mb-3 text-[12px] text-text-3">
          {msg("复制智能体配置与 Skill、MCP 绑定；不另存 CLI 登录信息或环境变量值。")}
        </p>
      )}
      <AgentSetup
        agent={agent}
        {...(duplicateSource ? { duplicateSource } : {})}
        onSaved={onClose}
        onCancel={onClose}
        onSavingChange={setSaving}
      />
    </Modal>
  );
}
