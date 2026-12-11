import {
  type ProjectConfiguration,
  type ProjectDefinitionView,
  type SaveProjectNavigationInput,
} from "@align/contracts";
import { createHash } from "node:crypto";

import { object, records, text, type WorkflowState } from "./workflow-store.js";

import { definitionViews, definitionNavigation } from "./template-definition.js";

const normalizedNavigation = (state: WorkflowState, views: readonly ProjectDefinitionView[]) => {
  const available = definitionNavigation(state, views);
  // Project overrides only apply to current targets. Legacy platform entries
  // are ignored on read and disappear from project.yaml only on an explicit save.
  const configured = records(state.config.navigation);
  const ordered = configured.flatMap((item) => {
    const target = available.find((entry) => entry.id === item.id);
    return target && typeof item.visible === "boolean"
      ? [{ ...target, visible: item.visible }]
      : [];
  });
  if (new Set(ordered.map((item) => item.id)).size !== ordered.length)
    throw new Error("Duplicate project navigation");
  return [
    ...ordered,
    ...available.filter((item) => !ordered.some((entry) => entry.id === item.id)),
  ];
};

const revision = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

function productDevelopment(state: WorkflowState, views: readonly ProjectDefinitionView[]) {
  const types = new Set(state.types.map((type) => type.id));
  const ids = new Set(views.map((view) => view.id));
  return (
    ["project", "module", "feature", "issue", "design", "research", "task"].every((id) =>
      types.has(id),
    ) && ["work", "context", "requirements", "tasks", "bugs", "feedback"].every((id) => ids.has(id))
  );
}

export function readProjectConfiguration(state: WorkflowState): ProjectConfiguration {
  const views = definitionViews(state);
  const items = normalizedNavigation(state, views);
  const template = object(state.config.template);
  return {
    ...(text(template.id)
      ? { template: { id: text(template.id), version: text(template.version) } }
      : {}),
    definition: {
      path: `.work/${text(state.config.definition) || "definition.yaml"}`,
      name: text(state.definition.name) || "自定义项目",
      description: text(state.definition.description),
      scenario:
        text(state.definition.scenario) === "research"
          ? "research"
          : productDevelopment(state, views)
            ? "product-development"
            : "custom",
      typeIds: state.types.map((type) => type.id),
      views,
    },
    navigation: { revision: revision({ items, views }), items },
  };
}

export function updateProjectNavigation(
  state: WorkflowState,
  input: SaveProjectNavigationInput,
): ProjectConfiguration {
  const current = readProjectConfiguration(state);
  if (input.expectedRevision !== current.navigation.revision)
    throw new Error("PROJECT_NAVIGATION_CONFLICT");
  const ids = current.navigation.items.map((item) => item.id);
  if (
    !Array.isArray(input.items) ||
    input.items.length !== ids.length ||
    new Set(input.items.map((item) => item.id)).size !== ids.length ||
    input.items.some((item) => !ids.includes(item.id) || typeof item.visible !== "boolean")
  )
    throw new Error("Invalid project navigation");
  state.config.navigation = input.items.map((item) => ({ id: item.id, visible: item.visible }));
  return readProjectConfiguration(state);
}
