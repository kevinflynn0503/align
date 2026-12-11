import type { CommandDescriptor, Language } from "@align/contracts";
import { projectStateDir } from "@align/real-host";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * How `align` finds the Host. Inside an Agent's process the Host has already
 * set `ALIGN_BRIDGE_URL`, `ALIGN_TOKEN` and `ALIGN_RUN`; in a person's
 * terminal none of them are set and the user token comes out of a
 * `bridge.json`, which the bridge writes when it starts.
 *
 * One Host serves several repositories and therefore runs several bridges, so
 * the file that matters is the one belonging to the repository the command is
 * run inside: `<stateDir>/projects/<repo-hash>/bridge.json`.
 *
 * Requests use node:http, not fetch: `task wait` and `task ask` park for tens
 * of minutes, well past undici's default header timeout.
 */

export interface BridgeFile {
  readonly url: string;
  readonly userToken: string;
  readonly repoRoot: string;
  readonly pid: number;
  readonly startedAt: string;
}

export interface Connection {
  readonly url: string;
  readonly token: string;
  /** Where the credentials came from; `align doctor` reports it. */
  readonly source: "env" | "bridge.json";
  readonly runId: string | null;
}

export interface CommandsResponse {
  readonly language: Language;
  readonly runId: string | null;
  readonly taskId: string | null;
  readonly commands: readonly CommandDescriptor[];
}

export interface CommandFailure {
  readonly code: string;
  readonly message: string;
  readonly hint: string;
}

export function stateDirOf(env: NodeJS.ProcessEnv = process.env): string {
  return env.ALIGN_STATE_DIR ?? join(homedir(), ".align");
}

function readAt(file: string): BridgeFile | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as BridgeFile;
  } catch {
    return null;
  }
}

/** The repository the command is run inside, or null outside a working tree. */
function repoRootOf(cwd: string): string | null {
  try {
    const out = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.trim() || null;
  } catch {
    return null;
  }
}

const samePath = (a: string, b: string): boolean => {
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  return a === b || real(a) === real(b);
};

/** Every bridge this state directory advertises, one per open repository. */
function publishedBridges(stateDir: string): BridgeFile[] {
  const dir = join(stateDir, "projects");
  let names: string[] = [];
  try {
    names = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
  return names.flatMap((name) => readAt(join(dir, name, "bridge.json")) ?? []);
}

/**
 * The bridge of the repository `cwd` is in: by hash first, then by the
 * `repoRoot` the published files carry (a checkout reached through a symlink
 * hashes differently from the path the Host opened). A Host that predates
 * per-project bridges wrote a single file at the top of the state directory,
 * and a state directory serving exactly one repository is unambiguous
 * wherever the command was run.
 */
export function readBridgeFile(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): BridgeFile | null {
  const stateDir = stateDirOf(env);
  const root = repoRootOf(cwd);
  const published = () => publishedBridges(stateDir);
  if (root) {
    const byHash = readAt(join(projectStateDir(stateDir, root), "bridge.json"));
    if (byHash && samePath(byHash.repoRoot, root)) return byHash;
    const byRoot = published().find((f) => samePath(f.repoRoot, root));
    if (byRoot) return byRoot;
    const legacy = readAt(join(stateDir, "bridge.json"));
    return legacy && samePath(legacy.repoRoot, root) ? legacy : null;
  }
  const legacy = readAt(join(stateDir, "bridge.json"));
  if (legacy) return legacy;
  const all = published();
  return all.length === 1 ? all[0]! : null;
}

export function discover(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): Connection | null {
  if (env.ALIGN_BRIDGE_URL && env.ALIGN_TOKEN)
    return {
      url: env.ALIGN_BRIDGE_URL,
      token: env.ALIGN_TOKEN,
      source: "env",
      runId: env.ALIGN_RUN ?? null,
    };
  const file = readBridgeFile(env, cwd);
  return file ? { url: file.url, token: file.userToken, source: "bridge.json", runId: null } : null;
}

function send(
  connection: Connection,
  path: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const target = new URL(path, connection.url);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname,
        method: payload === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          "x-align-token": connection.token,
          ...(payload === undefined ? {} : { "content-length": Buffer.byteLength(payload) }),
        },
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (data += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(data) as Record<string, unknown>);
          } catch {
            reject(new Error(data.slice(0, 200) || `HTTP ${res.statusCode}`));
          }
        });
      },
    );
    // A blocking command is expected to take as long as it takes.
    req.setTimeout(0);
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

export function listCommands(connection: Connection): Promise<CommandsResponse> {
  return send(connection, "/commands") as Promise<unknown> as Promise<CommandsResponse>;
}

export async function runCommand(
  connection: Connection,
  name: string,
  args: Record<string, unknown>,
): Promise<{ result?: unknown; error?: CommandFailure }> {
  return (await send(connection, "/command", { name, args })) as {
    result?: unknown;
    error?: CommandFailure;
  };
}
