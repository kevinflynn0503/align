import { flagSpelling, type CommandDescriptor, type TimelineEvent } from "@align/contracts";
import { Command, InvalidArgumentError, Option } from "commander";

import type { CommandFailure } from "./client.js";
import { renderTimeline } from "./timeline.js";

/**
 * The `align` subcommand tree, generated from the descriptors in
 * `@align/contracts` (docs/product/32 §7.3). `align --help` and the MCP
 * tool list therefore cannot drift: both are the same table rendered twice.
 */

export interface Io {
  out(line: string): void;
  err(line: string): void;
}

export type Invoke = (
  name: string,
  args: Record<string, unknown>,
  json: boolean,
) => Promise<number>;

function parseNumber(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) throw new InvalidArgumentError("Expected a finite number.");
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) throw new InvalidArgumentError(`Invalid number: ${value}`);
  return parsed;
}

function parseJsonList(value: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // reported below
  }
  throw new InvalidArgumentError("Expected a JSON array.");
}

function flagSpec(param: CommandDescriptor["params"][number], spelling = flagSpelling): string {
  const flag = spelling(param.name);
  if (param.type === "boolean") return `--${flag}`;
  if (param.type === "object[]") return `--${flag} <json>`;
  return `--${flag} <${param.name}${param.type === "string[]" ? "..." : ""}>`;
}

/** Positional values and options back into the flat args object a command takes. */
function collect(
  descriptor: CommandDescriptor,
  positionals: readonly unknown[],
  options: Record<string, unknown>,
): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  let index = 0;
  for (const param of descriptor.params) {
    if (param.kind === "positional") {
      const value = positionals[index++];
      if (value !== undefined) args[param.name] = value;
    } else if (options[param.name] !== undefined) {
      args[param.name] = options[param.name];
    }
  }
  return args;
}

export function buildProgram(
  descriptors: readonly CommandDescriptor[],
  invoke: Invoke,
  io: Io,
): Command {
  const program = new Command("align")
    .description("Align")
    .option("--json", "machine-readable output")
    .exitOverride()
    .configureOutput({
      writeOut: (s) => io.out(s.replace(/\n$/, "")),
      writeErr: (s) => io.err(s.replace(/\n$/, "")),
    });
  const groups = new Map<string, Command>();

  for (const descriptor of descriptors) {
    const path = descriptor.name.split(".");
    let parent = program;
    if (path.length > 1) {
      const key = path[0]!;
      let group = groups.get(key);
      if (!group) {
        group = parent.command(key).description(key);
        groups.set(key, group);
      }
      parent = group;
    }
    const leaf = parent.command(path.at(-1)!).description(descriptor.describe.en);
    for (const param of descriptor.params) {
      if (param.kind === "positional") {
        const spec = param.required ? `<${param.name}>` : `[${param.name}]`;
        if (param.type === "number") leaf.argument(spec, param.describe.en, parseNumber);
        else leaf.argument(spec, param.describe.en);
      } else {
        if (param.type === "number") leaf.option(flagSpec(param), param.describe.en, parseNumber);
        else if (param.type === "object[]")
          leaf.option(flagSpec(param), param.describe.en, parseJsonList);
        else leaf.option(flagSpec(param), param.describe.en);
        // The camelCase spelling the descriptors used before stays accepted, but out of --help.
        if (flagSpelling(param.name) !== param.name) {
          const alias = new Option(
            flagSpec(param, (name) => name),
            param.describe.en,
          ).hideHelp();
          if (param.type === "number") alias.argParser(parseNumber);
          else if (param.type === "object[]") alias.argParser(parseJsonList);
          leaf.addOption(alias);
        }
      }
    }
    leaf.action(async (...actionArgs: unknown[]) => {
      const self = actionArgs.at(-1) as Command;
      const options = actionArgs.at(-2) as Record<string, unknown>;
      const globals = self.optsWithGlobals() as { json?: boolean };
      const code = await invoke(
        descriptor.name,
        collect(descriptor, actionArgs.slice(0, -2), options),
        globals.json === true,
      );
      if (code !== 0) throw new ExitError(code);
    });
  }
  return program;
}

/** Raised after an action has already reported: carries only the exit code. */
export class ExitError extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
    this.name = "ExitError";
  }
}

/** Compact human text for a command result; `--json` prints the value instead. */
export function renderHuman(value: unknown, indent = ""): string {
  if (value === null || value === undefined) return `${indent}-`;
  if (typeof value !== "object") return `${indent}${String(value)}`;
  if (Array.isArray(value)) {
    if (!value.length) return `${indent}(none)`;
    return value
      .map((item) =>
        typeof item === "object" && item !== null
          ? renderHuman(item, `${indent}  `).replace(`${indent}  `, `${indent}- `)
          : `${indent}- ${String(item)}`,
      )
      .join("\n");
  }
  const lines: string[] = [];
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    if (item === null || typeof item !== "object") lines.push(`${indent}${key}: ${String(item)}`);
    else if (Array.isArray(item) && item.every((x) => typeof x !== "object"))
      lines.push(`${indent}${key}: ${item.length ? item.join(", ") : "(none)"}`);
    else lines.push(`${indent}${key}:`, renderHuman(item, `${indent}  `));
  }
  return lines.join("\n");
}

export function renderFailure(failure: CommandFailure): string {
  return failure.hint ? `${failure.message}\n${failure.hint}` : failure.message;
}

/** Which field of a result holds run events, when one does. */
function eventsKey(value: Record<string, unknown>): "timeline" | "events" | null {
  if (Array.isArray(value.timeline)) return "timeline";
  if (Array.isArray(value.events)) return "events";
  return null;
}

/**
 * A command's result as text. Everything is a field list except a run's
 * events, which read as a timeline rather than as nested objects.
 */
export function renderResult(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return renderHuman(value);
  const record = value as Record<string, unknown>;
  const key = eventsKey(record);
  if (!key) return renderHuman(value);
  const { [key]: events, ...rest } = record;
  const head = renderHuman(rest);
  const body = renderTimeline(events as readonly TimelineEvent[]);
  return [head, `${key}:`, body].filter(Boolean).join("\n");
}
