import { execFile } from "node:child_process";
import { delimiter } from "node:path";
import { userInfo } from "node:os";

/*
 * An app opened from the Dock or Finder inherits launchd's PATH
 * (`/usr/bin:/bin:/usr/sbin:/sbin`), not the one the person's shell builds.
 * CLIs installed with Homebrew, npm, Volta, bun, … live outside it, so the
 * runtime would find none of them — and a CLI that is a `#!/usr/bin/env node`
 * script also needs `node` on PATH to start. Ask the login shell for its PATH
 * once (the technique of `shell-env` / `fix-path`) and hand it to the Host.
 * The shell's entries come first; entries only the app had are kept after.
 */

const START = "__ALIGN_PATH_START__";
const END = "__ALIGN_PATH_END__";
const TIMEOUT_MS = 5_000;

function loginShell(env: NodeJS.ProcessEnv): string {
  if (env.SHELL) return env.SHELL;
  try {
    return userInfo().shell || "/bin/zsh";
  } catch {
    return "/bin/zsh";
  }
}

/** The PATH between the markers of a shell's output; startup noise around it is ignored. */
export function pathFromShellOutput(output: string): string | null {
  const start = output.lastIndexOf(START);
  const end = output.lastIndexOf(END);
  if (start < 0 || end <= start) return null;
  const value = output.slice(start + START.length, end).trim();
  return value || null;
}

/** `first` then whatever of `second` is not in it yet; empty entries dropped. */
export function mergePath(first: string, second: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of [...first.split(delimiter), ...second.split(delimiter)]) {
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    out.push(dir);
  }
  return out.join(delimiter);
}

function askShell(shell: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  return new Promise((done) => {
    execFile(
      shell,
      // interactive + login: zsh/bash read the same files a terminal tab reads
      ["-ilc", `printf '%s' "${START}\${PATH}${END}"`],
      {
        timeout: TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
        // keep oh-my-zsh & co. from prompting or auto-updating during the probe
        env: { ...env, DISABLE_AUTO_UPDATE: "true", ZSH_TMUX_AUTOSTARTED: "true" },
      },
      (_error, stdout) => done(pathFromShellOutput(String(stdout ?? ""))),
    );
  });
}

let cached: Promise<Record<string, string>> | null = null;

/** `{ PATH }` to add to the Host's environment; empty on Windows or when the shell gives nothing. */
export function shellPathEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): Promise<Record<string, string>> {
  if (process.platform === "win32") return Promise.resolve({});
  cached ??= askShell(loginShell(env), env).then((shellPath) =>
    shellPath ? { PATH: mergePath(shellPath, env.PATH ?? "") } : {},
  );
  return cached;
}
