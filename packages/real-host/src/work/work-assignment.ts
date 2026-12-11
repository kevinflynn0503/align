import { sameAssignee, type WorkAssignee } from "@align/contracts";
import { object, text, type Value } from "./workflow-store.js";

/** The only compatibility read: old .work node.agent means an explicit Agent assignment. */
export function readAssignment(node: Value): WorkAssignee | null {
  const legacy = text(node.agent) ? { kind: "agent" as const, id: text(node.agent) } : null;
  if (node.assignment === undefined) return legacy;
  const raw = object(node.assignment);
  if (node.assignment === null) {
    if (legacy) throw new Error("WORK_ASSIGNMENT_CONFLICT");
    return null;
  }
  if (!["agent", "person"].includes(text(raw.kind)) || !text(raw.id))
    throw new Error("WORK_ASSIGNMENT_INVALID");
  const assignment = { kind: raw.kind, id: raw.id } as WorkAssignee;
  if (legacy && !sameAssignee(legacy, assignment)) throw new Error("WORK_ASSIGNMENT_CONFLICT");
  return assignment;
}
export function writeAssignment(node: Value, assignment: WorkAssignee | null | undefined): void {
  if (assignment === undefined) return;
  if (assignment && !["agent", "person"].includes(assignment.kind))
    throw new Error("WORK_ASSIGNMENT_INVALID");
  node.assignment = assignment ? { ...assignment } : null;
  delete node.agent;
}
