import type { ProjectPerson, ProjectPersonUpdateInput, WorkAssignee } from "@align/contracts";
import type { MockState, Bus } from "./state.js";
import { nextId, now } from "./state.js";
/** The development Host stores only local contacts; Agents remain the project team. */
export class MockPeople {
  constructor(
    readonly state: MockState,
    readonly bus: Bus,
  ) {}
  check(root: string): void {
    if (!root || this.state.project?.repoRoot !== root) throw new Error("Project changed");
  }
  people(): ProjectPerson[] {
    return JSON.parse(this.state.files.get(".work/people.yaml") ?? '{"people":[]}').people;
  }
  savePeople(rows: ProjectPerson[]): void {
    this.state.files.set(".work/people.yaml", JSON.stringify({ people: rows }));
    this.bus.emit("people");
  }
  assertAssignment(value: WorkAssignee | null | undefined): void {
    if (!value) return;
    if (!["agent", "person"].includes(value.kind) || !value.id)
      throw new Error("WORK_ASSIGNMENT_INVALID");
    if (value.kind === "agent") {
      if (!this.state.agents.has(value.id)) throw new Error(`Unknown agent ${value.id}`);
    } else if (!this.people().some((p) => p.id === value.id && !p.archived))
      throw new Error("ASSIGNEE_NOT_FOUND");
  }
  createPerson(input: Pick<ProjectPerson, "name" | "description">): ProjectPerson {
    if (!input.name.trim()) throw new Error("PROJECT_PERSON_NAME_REQUIRED");
    const person = {
      ...input,
      id: nextId("person"),
      archived: false,
      createdAt: now(),
      updatedAt: now(),
      revision: nextId("revision"),
    };
    this.savePeople([...this.people(), person]);
    return person;
  }
  updatePerson(input: ProjectPersonUpdateInput): ProjectPerson {
    const current = this.people().find((p) => p.id === input.id);
    if (!current) throw new Error("PROJECT_PERSON_NOT_FOUND");
    if (current.revision !== input.expectedRevision) throw new Error("PROJECT_PERSON_CHANGED");
    const next = { ...current, ...input.patch, updatedAt: now(), revision: nextId("revision") };
    if (!next.name.trim()) throw new Error("PROJECT_PERSON_NAME_REQUIRED");
    this.savePeople(this.people().map((p) => (p.id === next.id ? next : p)));
    return next;
  }
}
