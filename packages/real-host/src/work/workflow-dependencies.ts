import { projectDependencies, type DependencyNode } from "@align/contracts";
import { createHash } from "node:crypto";
import {
  object,
  records,
  strings,
  text,
  type Value,
  type WorkflowState,
} from "./workflow-store.js";

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Status changes and ownership are bookkeeping; content and context references are execution input. */
export function nodeInputRevision(node: Value): string {
  return digest({
    title: node.title,
    type: node.type,
    parent: node.parent,
    goal: node.goal,
    acceptance: node.acceptance,
    inputs: node.inputs,
    outputs: node.outputs,
    paths: node.paths,
    docs: node.docs,
    fields: object(node.metadata).fields,
    adoptions: object(node.metadata).content_adoptions,
  });
}

/**
 * Only the predecessors this node reaches are looked at: the revision digest of a node is
 * computed when `projectDependencies` visits it, not for every node of the project (which made
 * building the views of N nodes hash N x N nodes).
 */
export function workflowDependencies(state: WorkflowState, node: Value) {
  const byId = new Map<string, Value>();
  for (const n of state.nodes) byId.set(text(n.id), n);
  const lazy: Pick<ReadonlyMap<string, DependencyNode>, "get"> = {
    get(id: string) {
      const n = byId.get(id);
      if (!n) return undefined;
      return {
        id: text(n.id),
        title: text(n.title),
        state: text(n.state),
        dependsOn: strings(n.depends_on),
        checks: records(object(n.result).checks).map((c) => ({ status: text(c.status) })),
        revision: digest({
          input: nodeInputRevision(n),
          state: n.state,
          result: n.result,
          dependsOn: n.depends_on,
        }),
      };
    },
  };
  return projectDependencies(strings(node.depends_on), lazy);
}
