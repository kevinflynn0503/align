import { assigneeFromKey } from "@align/contracts";
import { msg } from "../lib/i18n.js";
import type { Data } from "./types.js";

/** Identity keys remain values; labels are a fresh projection of the one project roster. */
export function workAssigneeOptions(
  source: Pick<Data, "agents" | "people">,
  legacy: readonly string[] = [],
) {
  const labels: Record<string, string> = { "": msg("未指定") };
  const options = [""];
  for (const agent of source.agents) {
    const key = `agent:${agent.id}`;
    labels[key] = agent.name;
    if (!agent.archived) options.push(key);
  }
  for (const person of source.people) {
    const key = `person:${person.id}`;
    labels[key] = person.name;
    if (!person.archived) options.push(key);
  }
  for (const label of new Set(legacy.filter(Boolean)))
    if (!assigneeFromKey(label)) {
      labels[label] = label.startsWith("squad:")
        ? msg("历史负责人（需重新指定）")
        : msg("未关联：{0}", label);
      if (!label.startsWith("squad:")) options.push(label);
    }
  return { options, labels };
}
