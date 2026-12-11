/**
 * Environment variables the user asked to give one CLI (settings › runtimes):
 * `claude` on PATH may be a guard wrapper that needs `CLAUDE_GUARD_ASSUME_YES=1`
 * to run unattended, another CLI wants a proxy. `RuntimeInfoStore` fills this
 * registry from `runtimes.json`; every task of the runtime behind `key` carries
 * it to the daemon as the agent's custom environment. Keyed by catalog key,
 * like `ALIGN_<KEY>_BIN`.
 */

const EMPTY: Readonly<Record<string, string>> = Object.freeze({});
const overrides = new Map<string, Readonly<Record<string, string>>>();

/** What the user set for the CLI behind `key`; empty when nothing was. */
export function envFor(key: string): Readonly<Record<string, string>> {
  return overrides.get(key) ?? EMPTY;
}

/** Replace (or, with `null` / `{}`, clear) the variables for `key`. */
export function setEnvFor(key: string, env: Readonly<Record<string, string>> | null): void {
  const clean = Object.fromEntries(
    Object.entries(env ?? {}).filter(([name, value]) => name.trim() && typeof value === "string"),
  );
  if (Object.keys(clean).length === 0) overrides.delete(key);
  else overrides.set(key, Object.freeze(clean));
}
