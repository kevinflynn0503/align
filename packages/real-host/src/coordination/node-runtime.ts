/** Internal Node programs use the Host's shipped runtime, never a shell's PATH lookup. */
export function nodeCommand(): { command: string; env: Record<string, string> } {
  return {
    command: process.env.ALIGN_NODE_EXECUTABLE?.trim() || process.execPath,
    // Plain Node ignores this; the app executable must enter Node mode.
    env: { ELECTRON_RUN_AS_NODE: "1" },
  };
}

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

/** The generated terminal entry retains the same runtime, resources and state as its Host. */
export function cliLauncher(entry: string, stateDir: string): string {
  const node = nodeCommand();
  const env = {
    ...node.env,
    ALIGN_NODE_EXECUTABLE: node.command,
    ALIGN_CLI_ENTRY: entry,
    ALIGN_STATE_DIR: stateDir,
    ...(process.env.ALIGN_HOST_VERSION
      ? { ALIGN_HOST_VERSION: process.env.ALIGN_HOST_VERSION }
      : {}),
    ...(process.env.ALIGN_RESOURCE_DIR
      ? { ALIGN_RESOURCE_DIR: process.env.ALIGN_RESOURCE_DIR }
      : {}),
    ...(process.env.ALIGN_HOST_ENTRY ? { ALIGN_HOST_ENTRY: process.env.ALIGN_HOST_ENTRY } : {}),
  };
  const assignments = Object.entries(env).map(([key, value]) => quote(`${key}=${value}`));
  return `#!/bin/sh\nexec /usr/bin/env ${assignments.join(" ")} ${quote(node.command)} ${quote(entry)} "$@"\n`;
}
