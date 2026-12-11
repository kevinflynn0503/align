import {
  agentMcpConfig,
  normalizeAgentConfiguration,
  type Agent,
  type AgentInput,
  type AgentRole,
  type NativeSkillRef,
  type Annotation,
  type AnnotationInput,
} from "@align/contracts";
import { randomUUID } from "node:crypto";

import { records, strings, text, type Value } from "./workflow-store.js";
import { annotationAnchorFields } from "./document-annotations.js";

/*
 * The two lists the Host keeps beside the work tree: `.work/agents.yaml`
 * (`agents:` — who may be given work) and `.work/annotations.yaml`
 * (`annotations:` — comments pinned to quotes in registered files). Both are
 * plain serialisations of the contract objects, plus `createdAt`/`updatedAt`
 * on an Agent so a person can tell a fresh definition from an old one.
 */

export const AGENTS_FILE = "agents.yaml";
export const ANNOTATIONS_FILE = "annotations.yaml";

const ROLES: readonly AgentRole[] = ["worker", "coordinator", "reviewer"];
const PROVIDERS = new Set(["codex", "claude-code", "opencode"]);
const IDENTIFIER = /^[\p{L}\p{N}][\p{L}\p{N}_.:-]*$/u;

/** Invalid saved exclusions fail closed instead of becoming an empty runtime policy. */
function nativeSkillExclusions(value: unknown): readonly NativeSkillRef[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 256)
    throw new Error("Invalid native Skill exclusions");
  return value.map((entry: unknown): NativeSkillRef => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new Error("Invalid native Skill exclusion");
    const raw = entry as Record<string, unknown>;
    for (const key of ["runtimeId", "scopeId", "key", "name"])
      if (typeof raw[key] !== "string" || !(raw[key] as string).trim())
        throw new Error("Invalid native Skill exclusion identity");
    if (
      !["provider", "universal", "project", "plugin"].includes(String(raw.root)) ||
      (raw.plugin !== undefined && (typeof raw.plugin !== "string" || !raw.plugin.trim()))
    )
      throw new Error("Invalid native Skill exclusion source");
    return {
      runtimeId: raw.runtimeId as string,
      scopeId: raw.scopeId as string,
      root: raw.root as NativeSkillRef["root"],
      key: raw.key as string,
      name: raw.name as string,
      ...(typeof raw.plugin === "string" ? { plugin: raw.plugin } : {}),
    };
  });
}

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const rounded = Math.floor(value);
  return rounded > 0 ? rounded : undefined;
}

function agentView(raw: Value): Agent {
  const provider = text(raw.provider);
  const role = text(raw.role) as AgentRole;
  const maxConcurrent = positiveInt(raw.maxConcurrent);
  const disabledRuntimeSkills = nativeSkillExclusions(raw.disabledRuntimeSkills);
  return {
    ...normalizeAgentConfiguration(raw),
    id: text(raw.id),
    name: text(raw.name) || text(raw.id),
    provider: PROVIDERS.has(provider) ? (provider as Agent["provider"]) : "codex",
    model: text(raw.model),
    instructions: text(raw.instructions),
    isolation: raw.isolation === "shared" ? "shared" : "worktree",
    effort: text(raw.effort),
    archived: raw.archived === true,
    ...(text(raw.runtime) ? { runtime: text(raw.runtime) } : {}),
    ...(ROLES.includes(role) ? { role } : {}),
    ...(maxConcurrent !== undefined ? { maxConcurrent } : {}),
    mcp: agentMcpConfig(
      raw.mcp,
      Array.isArray(raw.mcpServers) ? strings(raw.mcpServers) : undefined,
    ),
    ...(Array.isArray(raw.skills) ? { skills: strings(raw.skills) } : {}),
    ...(disabledRuntimeSkills !== undefined ? { disabledRuntimeSkills } : {}),
  };
}

export function agentsOf(document: Value): Agent[] {
  const agents = records(document.agents).filter((raw) => text(raw.id));
  const ids = agents.map((raw) => text(raw.id));
  if (new Set(ids).size !== ids.length) throw new Error("Duplicate agent id");
  return agents.map(agentView);
}

/** Upserts `input` into the document's list; returns what the Host now serves for it. */
export function saveAgentRecord(document: Value, input: AgentInput): Agent {
  if (!IDENTIFIER.test(input.id)) throw new Error("Invalid agent id: " + input.id);
  if (!input.name.trim()) throw new Error("An agent requires a name: " + input.id);
  const list = records(document.agents);
  const at = new Date().toISOString();
  const existing = list.find((raw) => raw.id === input.id);
  const maxConcurrent = positiveInt(input.maxConcurrent);
  const { maxConcurrent: _ignoredMaxConcurrent, ...restInput } = input;
  const agent: Agent = {
    ...restInput,
    ...normalizeAgentConfiguration(input),
    name: input.name.trim(),
    effort: input.effort ?? "",
    archived: input.archived ?? false,
    ...(maxConcurrent !== undefined ? { maxConcurrent } : {}),
  };
  const record: Value = {
    ...Object.fromEntries(Object.entries(agent).filter(([, value]) => value !== undefined)),
    ...(agent.skills ? { skills: [...agent.skills] } : {}),
    ...(agent.disabledRuntimeSkills
      ? { disabledRuntimeSkills: nativeSkillExclusions(agent.disabledRuntimeSkills) }
      : {}),
    createdAt: text(existing?.createdAt) || at,
    updatedAt: at,
  };
  if (existing) list[list.indexOf(existing)] = record;
  else list.push(record);
  document.agents = list;
  return agentView(record);
}

function annotationView(raw: Value): Annotation {
  return {
    id: text(raw.id),
    path: text(raw.path),
    quote: text(raw.quote),
    ...annotationAnchorFields({
      quote: text(raw.quote),
      anchor: raw.anchor as Annotation["anchor"],
    }),
    comment: text(raw.comment),
    author: text(raw.author),
    createdAt: text(raw.createdAt),
    taskId: text(raw.taskId) || null,
  };
}

export function annotationsOf(document: Value): Annotation[] {
  return records(document.annotations)
    .filter((raw) => text(raw.id))
    .map(annotationView);
}

export function saveAnnotationRecord(document: Value, input: AnnotationInput): Annotation {
  const list = records(document.annotations);
  const existing = input.id ? list.find((raw) => raw.id === input.id) : undefined;
  const annotation: Annotation = {
    ...input,
    ...annotationAnchorFields({ quote: input.quote, anchor: input.anchor }),
    id: text(existing?.id) || input.id || `ann-${randomUUID().slice(0, 8)}`,
    createdAt: text(existing?.createdAt) || new Date().toISOString(),
  };
  const record: Value = { ...annotation };
  if (existing) list[list.indexOf(existing)] = record;
  else list.push(record);
  document.annotations = list;
  return annotationView(record);
}

export function deleteAnnotationRecord(document: Value, id: string): void {
  document.annotations = records(document.annotations).filter((raw) => raw.id !== id);
}
