import { parse } from "yaml";

import type { WorkTypeDefinition } from "./objects.js";

/*
 * How a `definition.yaml` becomes work types. One implementation, used by every
 * reader: the Host parses the file a project owns, the mock resolves the two
 * scenarios it offers, and a test resolves a template straight off disk. A
 * second resolver is what let a label drift while both sides type-checked.
 *
 * Two doors, one resolution. `workTypesFromDefinition` takes a declaration a
 * caller wrote in TypeScript and only resolves it; `parseWorkDefinitionTypes`
 * takes whatever a YAML document happened to contain, coerces it, and then
 * enforces the rules a project file has to satisfy before the Host trusts it.
 * What a state MEANS is not decided here — `work-states.ts` owns that.
 */

/** One work type as `definition.yaml` declares it, before it is validated. */
export interface WorkTypeDeclaration {
  readonly label?: string;
  readonly role?: string;
  readonly states?: readonly string[];
  readonly children?: readonly string[];
  readonly state_labels?: Readonly<Record<string, string>>;
}

/** The declaration document: the types, and the labels shared by all of them. */
export interface WorkDefinitionDeclaration {
  readonly types?: Readonly<Record<string, WorkTypeDeclaration>>;
  readonly state_labels?: Readonly<Record<string, string>>;
}

const ROLES = new Set(["project", "scope", "work", "task"]);
const IDENTIFIER = /^[\p{L}\p{N}][\p{L}\p{N}_.:-]*$/u;

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const asText = (value: unknown): string | undefined =>
  typeof value === "string" && value ? value : undefined;
const asTexts = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(asText).filter((entry): entry is string => Boolean(entry)) : [];
const asLabels = (value: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(asObject(value)).flatMap(([state, word]) => {
      const label = asText(word);
      return label ? [[state, label] as const] : [];
    }),
  );

/**
 * The declared types as a consumer reads them: a state's label is the type's own
 * word, else the document's shared word, else the state itself.
 */
export function workTypesFromDefinition(
  definition: WorkDefinitionDeclaration,
): WorkTypeDefinition[] {
  const shared = definition.state_labels ?? {};
  return Object.entries(definition.types ?? {}).map(([id, declared]) => {
    const states = declared.states ?? [];
    const own = declared.state_labels ?? {};
    return {
      id,
      label: declared.label ?? id,
      role: (declared.role ?? "work") as WorkTypeDefinition["role"],
      states,
      children: declared.children ?? [],
      stateLabels: Object.fromEntries(
        states.map((state) => [state, own[state] ?? shared[state] ?? state]),
      ),
    };
  });
}

/** A `definition.yaml` document as its readers get it: the declaration format's own parse. */
export function workDefinitionDocument(text: string): Record<string, unknown> {
  return asObject(parse(text));
}

/** A YAML document's `types`/`state_labels` as a declaration, values coerced. */
export function workDefinitionDeclaration(document: unknown): WorkDefinitionDeclaration {
  const raw = asObject(document);
  return {
    state_labels: asLabels(raw.state_labels),
    types: Object.fromEntries(
      Object.entries(asObject(raw.types)).map(([id, value]) => {
        const declared = asObject(value);
        const label = asText(declared.label);
        const role = asText(declared.role);
        return [
          id,
          {
            ...(label === undefined ? {} : { label }),
            ...(role === undefined ? {} : { role }),
            states: asTexts(declared.states),
            children: asTexts(declared.children),
            state_labels: asLabels(declared.state_labels),
          },
        ];
      }),
    ),
  };
}

/**
 * The work types a definition document declares, refusing a document a project
 * could not run on: an unusable type id, a role outside the four, no states, a
 * repeated state, or a child type nobody declares.
 */
export function parseWorkDefinitionTypes(document: unknown): WorkTypeDefinition[] {
  const declaration = workDefinitionDeclaration(document);
  for (const [id, declared] of Object.entries(declaration.types ?? {})) {
    const states = declared.states ?? [];
    if (
      !IDENTIFIER.test(id) ||
      !ROLES.has(declared.role ?? "") ||
      states.length === 0 ||
      new Set(states).size !== states.length
    )
      throw new Error("Invalid work type definition: " + id);
  }
  const types = workTypesFromDefinition(declaration);
  for (const type of types)
    if (type.children.some((child) => !types.some((candidate) => candidate.id === child)))
      throw new Error("Unknown allowed child type: " + type.id);
  return types;
}
