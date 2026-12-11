import { session } from "electron";

/*
 * CLIs the Host launches (Codex, Claude Code, …) reach their model services
 * through the proxy named in HTTPS_PROXY / HTTP_PROXY. A terminal has those
 * set by the person's shell; an app opened from the Dock or Finder has none,
 * and the CLIs do not read the macOS system proxy themselves — so behind a
 * system proxy every turn would hang on "waiting for network". When the
 * environment names no proxy, carry the system one (as Chromium resolves it
 * for the same endpoint) into the Host's environment. An explicit variable
 * always wins.
 */

const PROXY_VARS = ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"] as const;
const PROBE_URL = "https://chatgpt.com";
const LOCAL = "localhost,127.0.0.1,::1";

/** `PROXY host:port; DIRECT` → `http://host:port`; SOCKS → `socks5h://…`; DIRECT → null. */
export function proxyUrlFromPac(pac: string): string | null {
  for (const entry of pac.split(";")) {
    const [kind, address] = entry.trim().split(/\s+/);
    if (!kind || !address) continue;
    switch (kind.toUpperCase()) {
      case "PROXY":
      case "HTTP":
        return `http://${address}`;
      case "HTTPS":
        return `https://${address}`;
      case "SOCKS":
      case "SOCKS5":
        return `socks5h://${address}`;
    }
  }
  return null;
}

export function namesProxy(env: NodeJS.ProcessEnv): boolean {
  return PROXY_VARS.some((name) => Boolean(env[name]?.trim() || env[name.toLowerCase()]?.trim()));
}

/** The proxy variables to add to the Host's environment; empty when none are needed. */
export async function networkEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): Promise<Record<string, string>> {
  if (namesProxy(env)) return {};
  let pac: string;
  try {
    pac = await session.defaultSession.resolveProxy(PROBE_URL);
  } catch {
    return {};
  }
  const url = proxyUrlFromPac(pac);
  if (!url) return {};
  const noProxy = env.NO_PROXY ?? env.no_proxy ?? LOCAL;
  const vars: Record<string, string> = { NO_PROXY: noProxy, no_proxy: noProxy };
  if (url.startsWith("socks")) {
    vars.ALL_PROXY = url;
    vars.all_proxy = url;
  } else {
    for (const name of ["HTTPS_PROXY", "HTTP_PROXY"]) {
      vars[name] = url;
      vars[name.toLowerCase()] = url;
    }
  }
  return vars;
}
