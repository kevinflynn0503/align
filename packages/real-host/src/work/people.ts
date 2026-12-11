import { hostText } from "@align/contracts";
import type {
  Agent,
  ProjectPerson,
  ProjectPersonUpdateInput,
  WorkAssignee,
} from "@align/contracts";
import { randomUUID, createHash } from "node:crypto";
import { WorkflowStore, records, text, type Value } from "./workflow-store.js";
export const PEOPLE_FILE = "people.yaml";
export const recordRevision = (record: unknown): string =>
  createHash("sha256")
    .update(
      JSON.stringify(record, (_key, value) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
          : value,
      ),
    )
    .digest("hex");
const at = () => new Date().toISOString();
function version<T extends object>(record: T): T & { revision: string } {
  const { revision: _ignored, ...body } = record as T & { revision?: string };
  return { ...body, revision: recordRevision(body) } as T & { revision: string };
}
function requireUnique(rows: readonly { id: string }[]): void {
  if (rows.some((row) => !row.id) || new Set(rows.map((r) => r.id)).size !== rows.length)
    throw new Error("PROJECT_IDENTITY_INVALID");
}
export function peopleOf(document: Value): ProjectPerson[] {
  const rows = records(document.people).map((raw) =>
    version({
      id: text(raw.id),
      name: text(raw.name),
      description: text(raw.description),
      archived: raw.archived === true,
      createdAt: text(raw.createdAt),
      updatedAt: text(raw.updatedAt),
    }),
  );
  requireUnique(rows);
  return rows;
}

/** Local contacts and canonical assignment validation; the project roster owns Agents. */
export class ProjectPeople {
  readonly store: WorkflowStore;
  constructor(
    readonly root: string,
    readonly agents: () => Promise<readonly Agent[]>,
  ) {
    this.store = new WorkflowStore(root);
  }
  people(): Promise<ProjectPerson[]> {
    return this.store.readDocument(PEOPLE_FILE).then(peopleOf);
  }
  async assertAssignment(value: WorkAssignee | null | undefined): Promise<void> {
    if (!value) return;
    if (
      !["agent", "person"].includes(value.kind) ||
      typeof value.id !== "string" ||
      !value.id ||
      value.id.length > 200
    )
      throw new Error("WORK_ASSIGNMENT_INVALID");
    if (value.kind === "agent") {
      if (!(await this.agents()).some((a) => a.id === value.id))
        throw new Error(hostText("zh").errors.unknownAgent(value.id));
    } else if (!(await this.people()).some((person) => person.id === value.id && !person.archived))
      throw new Error("ASSIGNEE_NOT_FOUND");
  }
  createPerson(input: Pick<ProjectPerson, "name" | "description">): Promise<ProjectPerson> {
    if (!input.name.trim()) return Promise.reject(new Error("PROJECT_PERSON_NAME_REQUIRED"));
    const createdAt = at();
    const person = version({
      ...input,
      name: input.name.trim(),
      id: randomUUID(),
      archived: false,
      createdAt,
      updatedAt: createdAt,
    });
    return this.store.mutateDocument(PEOPLE_FILE, (doc) => {
      doc.people = [...peopleOf(doc), person];
      return person;
    });
  }
  updatePerson(input: ProjectPersonUpdateInput): Promise<ProjectPerson> {
    return this.store.mutateDocument(PEOPLE_FILE, (doc) => {
      const rows = peopleOf(doc);
      const current = rows.find((p) => p.id === input.id);
      if (!current) throw new Error("PROJECT_PERSON_NOT_FOUND");
      if (current.revision !== input.expectedRevision) throw new Error("PROJECT_PERSON_CHANGED");
      const updated = version({ ...current, ...input.patch, updatedAt: at() });
      if (!updated.name.trim()) throw new Error("PROJECT_PERSON_NAME_REQUIRED");
      doc.people = rows.map((p) => (p.id === input.id ? updated : p));
      return updated;
    });
  }
}
