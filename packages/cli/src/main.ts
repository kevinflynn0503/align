#!/usr/bin/env node
import { COMMANDS, commandFamilies, hostText } from "@align/contracts";
import { CommanderError } from "commander";
import { realpathSync } from "node:fs";

import {
  discover,
  listCommands,
  runCommand,
  type CommandFailure,
  type Connection,
} from "./client.js";
import {
  buildProgram,
  ExitError,
  renderFailure,
  renderHuman,
  renderResult,
  type Io,
} from "./commands.js";
import { addHostCommands } from "./host.js";

/**
 * `align` (docs/product/32 §7): one command surface for the Agent inside a
 * Run and for a person in a terminal. Exit code 0 on success, 1 on any error;
 * `--json` prints the raw result, otherwise compact text. Blocking commands
 * (`task wait`, `task send --wait`, `task ask`) keep the connection open until
 * the Host answers.
 */

const consoleIo: Io = {
  out: (line) => process.stdout.write(line + "\n"),
  err: (line) => process.stderr.write(line + "\n"),
};

function report(io: Io, json: boolean, failure: CommandFailure): number {
  io.err(json ? JSON.stringify(failure) : renderFailure(failure));
  return 1;
}

function notConnected(io: Io, json: boolean): number {
  const text = hostText(undefined);
  return report(io, json, {
    code: "not_connected",
    message: text.errors.notConnected,
    hint: text.hints.notConnected,
  });
}

/**
 * `doctor` answers even when nothing is listening — that is most of what it is
 * for — so its offline half is rendered here rather than on the Host.
 */
async function doctor(connection: Connection | null, io: Io, json: boolean): Promise<number> {
  if (!connection) {
    const offline = {
      connected: false,
      url: null,
      families: commandFamilies(),
      hint: hostText(undefined).hints.notConnected,
    };
    io.out(json ? JSON.stringify(offline) : renderHuman(offline));
    return 1;
  }
  const listed = await listCommands(connection);
  const answer = await runCommand(connection, "doctor", {});
  if (answer.error) return report(io, json, answer.error);
  const full = {
    ...(answer.result as Record<string, unknown>),
    source: connection.source,
    commands: listed.commands.length,
  };
  io.out(json ? JSON.stringify(full) : renderHuman(full));
  return 0;
}

export async function main(argv: readonly string[], io: Io = consoleIo): Promise<number> {
  const connection = discover();
  const program = buildProgram(
    COMMANDS,
    async (name, args, json) => {
      if (name === "doctor")
        return doctor(connection, io, json).catch(() => notConnected(io, json));
      if (!connection) return notConnected(io, json);
      let answer: { result?: unknown; error?: CommandFailure };
      try {
        answer = await runCommand(connection, name, args);
      } catch (error) {
        return report(io, json, {
          code: "transport",
          message: (error as Error).message,
          hint: hostText(undefined).hints.notConnected,
        });
      }
      if (answer.error) return report(io, json, answer.error);
      io.out(json ? JSON.stringify(answer.result ?? null) : renderResult(answer.result));
      return 0;
    },
    io,
  );
  // `host …` talks to the supervisor, not to a Host: it must work when there is none.
  addHostCommands(program, io);

  try {
    await program.parseAsync([...argv], { from: "user" });
    return 0;
  } catch (error) {
    if (error instanceof ExitError) return error.code;
    if (error instanceof CommanderError) return error.exitCode === 0 ? 0 : 1;
    io.err((error as Error).message);
    return 1;
  }
}

function invokedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  if (entry === import.meta.filename) return true;
  try {
    return realpathSync(entry) === import.meta.filename;
  } catch {
    return false;
  }
}

if (invokedDirectly()) process.exitCode = await main(process.argv.slice(2));
