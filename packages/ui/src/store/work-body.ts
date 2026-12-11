import type { TreeNode } from "../data/model.js";
import { canonicalWorkBodyPath } from "@align/contracts";
import type { ContextResource } from "./types.js";

/** One registered Markdown can be the body's canonical file; other files remain references. */
export function canonicalBodyPath(
  node: TreeNode,
  resources: readonly ContextResource[],
): string | undefined {
  return canonicalWorkBodyPath(node, resources);
}

export function isWorkBodyResource(
  resource: ContextResource,
  nodes: readonly TreeNode[],
  resources: readonly ContextResource[],
): boolean {
  const node = nodes.find((item) => item.id === resource.ownerId);
  return Boolean(node && canonicalBodyPath(node, resources) === resource.path);
}

export function ownDocuments(
  node: TreeNode,
  resources: readonly ContextResource[],
): ContextResource[] {
  const path = canonicalBodyPath(node, resources);
  return resources.filter((resource) => resource.path === path);
}
