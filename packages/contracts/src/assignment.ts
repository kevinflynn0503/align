/** Project-local identities. A person is a local contact, never an authenticated account. */
export type WorkAssignee =
  | { readonly kind: "agent"; readonly id: string }
  | { readonly kind: "person"; readonly id: string };
export type ExecutionAssignee = Extract<WorkAssignee, { kind: "agent" }>;

export interface ProjectPerson {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly archived: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revision: string;
}
export interface ProjectPersonUpdateInput {
  readonly id: string;
  readonly expectedRevision: string;
  readonly patch: Partial<Pick<ProjectPerson, "name" | "description" | "archived">>;
}
export function sameAssignee(
  a: WorkAssignee | null | undefined,
  b: WorkAssignee | null | undefined,
): boolean {
  return a?.kind === b?.kind && a?.id === b?.id;
}
export function agentAssignee(id: string | null | undefined): WorkAssignee | null {
  return id ? { kind: "agent", id } : null;
}
export function assigneeKey(value: WorkAssignee | null | undefined): string {
  return value ? `${value.kind}:${value.id}` : "";
}

/** Work-backed table cells project the same identity as an unambiguous, serializable key. */
export function assigneeFromKey(value: string): WorkAssignee | null {
  const match = /^(agent|person):(.+)$/.exec(value);
  return match ? { kind: match[1] as WorkAssignee["kind"], id: match[2]! } : null;
}
