import { COMMANDS } from "@align/contracts";

import { CommandRegistry } from "../registry.js";
import { appCommands } from "./apps.js";
import { boardCommands } from "./board.js";
import { briefCommands } from "./brief.js";
import { channelCommands } from "./channels.js";
import { contextCommands } from "./context.js";
import { decisionCommands } from "./decisions.js";
import { memoryCommands } from "./memory.js";
import { noteCommands } from "./notes.js";
import { planCommands } from "./plan.js";
import { reviewCommands } from "./review.js";
import { sendCommands } from "./send.js";
import { taskCommands } from "./task.js";
import { workspaceCommands } from "./workspace.js";

/**
 * The one registry the bridge serves. Building it asserts that every command
 * in the table has a handler, so a descriptor added in `contracts` cannot ship
 * as a command the CLI offers and the Host cannot run.
 */
export function createRegistry(): CommandRegistry {
  const registry = new CommandRegistry([
    ...taskCommands,
    ...decisionCommands,
    ...contextCommands,
    ...sendCommands,
    ...workspaceCommands,
    ...briefCommands,
    ...channelCommands,
    ...appCommands,
    ...boardCommands,
    ...memoryCommands,
    ...noteCommands,
    ...planCommands,
    ...reviewCommands,
  ]);
  const missing = registry.missing(COMMANDS);
  if (missing.length) throw new Error(`commands without a handler: ${missing.join(", ")}`);
  return registry;
}
