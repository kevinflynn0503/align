import { normalizeAgentEnvRefs } from "@align/contracts";
import { MIN_SECRET_LENGTH } from "./secrets.js";

/** Resolve names only after provider configuration is loaded; values stay within one execution. */
export function resolveAgentEnvironment(
  refs: unknown,
  source: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(normalizeAgentEnvRefs(refs)).map(([target, name]) => {
      const value = source[name];
      // Short control values are not credential settings and cannot be safely redacted from protocol diagnostics.
      if (
        typeof value !== "string" ||
        value.length < MIN_SECRET_LENGTH ||
        value.length > 65_536 ||
        /\p{Cc}/u.test(value)
      )
        throw new Error(`Agent credential reference is missing or invalid: ${target}`);
      return [target, value];
    }),
  );
}
