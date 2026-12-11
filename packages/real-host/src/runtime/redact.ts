/*
 * The Host's one redaction implementation. The pattern table is a port of the
 * vendored `server/pkg/redact` (third_party/multica, same order, same
 * placeholders); on top of it come the exact secret values ("canaries") a run
 * knows about, and — for process/RPC diagnostics only — Align's own
 * prompt/cookie/session scrubbing. Every boundary that must not leak a
 * credential calls this module; nothing else keeps a pattern list.
 */

const PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED AWS KEY]"],
  [
    /(?:aws_secret_access_key|secret_?access_?key)\s*[=:]\s*[A-Za-z0-9/+=]{40}/gi,
    "[REDACTED AWS SECRET]",
  ],
  [
    /-----BEGIN[A-Z\s]*PRIVATE KEY-----[\s\S]*?-----END[A-Z\s]*PRIVATE KEY-----/g,
    "[REDACTED PRIVATE KEY]",
  ],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{36,255}\b/g, "[REDACTED GITHUB TOKEN]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,255}\b/g, "[REDACTED GITHUB TOKEN]"],
  [/\bsk-[A-Za-z0-9_-]{20,}\b/g, "[REDACTED API KEY]"],
  [/\bxox[bporase]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED SLACK TOKEN]"],
  [/\bxapp-[A-Za-z0-9-]{10,}\b/g, "[REDACTED SLACK TOKEN]"],
  [/\bglpat-[A-Za-z0-9_-]{20,}\b/g, "[REDACTED GITLAB TOKEN]"],
  [/(?:\b|(\\[bfnrt]))(?:mat|mul|mdt|mcn)_[0-9a-fA-F]{40}\b/g, "$1[REDACTED_ALIGN_RUNTIME_TOKEN]"],
  [/\bAIza[0-9A-Za-z_-]{35}([^0-9A-Za-z_-]|$)/g, "[REDACTED GOOGLE API KEY]$1"],
  [/\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/g, "[REDACTED STRIPE KEY]"],
  [/\bey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED JWT]"],
  [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]"],
  [
    /(?:postgres|mysql|mongodb|redis|amqp)(?:ql)?:\/\/[^:\s]+:[^@\s]+@/gi,
    "[REDACTED CONNECTION STRING]@",
  ],
  [
    /(?:API_KEY|API_SECRET|SECRET_KEY|SECRET|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|DATABASE_URL|DB_PASSWORD|DB_URL|REDIS_URL|PASSWORD|TOKEN)\s*[=:]\s*\S+/gi,
    "[REDACTED CREDENTIAL]",
  ],
];

/** Align-only: values that are not secret-shaped but must not enter a diagnostic. */
const DIAGNOSTIC_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [
    /("(?:userToken|token|secret|password|apiKey|privateKey|authorization|cookie|prompt|session(?:Id)?)"\s*:\s*)"(?:\\.|[^"])*"/gi,
    '$1"[REDACTED]"',
  ],
  [/(\bprompt\s*[=:]\s*)[\s\S]*/i, "$1[REDACTED]"],
  [/([?&](?:token|secret|password|api[_-]?key|authorization|session)=)[^&#\s]+/gi, "$1[REDACTED]"],
  [/(\bcookie\s*:\s*)[^\r\n]+/gi, "$1[REDACTED]"],
];

/** After the vendored table, so `Authorization: Bearer x` loses the bearer value, not just the word. */
const DIAGNOSTIC_ASSIGNMENTS: readonly (readonly [RegExp, string])[] = [
  [
    /((?:[A-Z][A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)|userToken|api[_-]?key|private[_-]?key|x-align-token|authorization|session(?:Id)?)\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
    "$1[REDACTED]",
  ],
];

const MARK = "[REDACTED]";

/** Replace exact secret values (raw and JSON-escaped), longest first so a prefix cannot survive. */
export function redactCanaries(text: string, canaries: readonly string[]): string {
  for (const value of canaries.filter(Boolean).sort((a, b) => b.length - a.length))
    text = text.replaceAll(value, MARK).replaceAll(JSON.stringify(value).slice(1, -1), MARK);
  return text;
}

function scrub(text: string, table: readonly (readonly [RegExp, string])[]): string {
  for (const [pattern, replacement] of table) text = text.replace(pattern, replacement);
  return text;
}

/** Known secret values first, then the vendored credential shapes. */
export function redactText(text: string, canaries: readonly string[] = []): string {
  return scrub(redactCanaries(text, canaries), PATTERNS);
}

/** Process/RPC diagnostics: everything `redactText` does, plus prompt/cookie/session values. */
export function redactDiagnosticText(value: unknown, canaries: readonly string[] = []): string {
  const text = value instanceof Error ? value.message : String(value);
  const early = scrub(redactCanaries(text, canaries), DIAGNOSTIC_PATTERNS);
  return scrub(redactText(early, canaries), DIAGNOSTIC_ASSIGNMENTS);
}

/** Display/diagnostic structures after protocol parsing; never mutate wire JSON or identifiers in transit. */
export function redactValue<T>(value: T, canaries: readonly string[]): T {
  if (!canaries.length) return value;
  const visit = (item: unknown): unknown => {
    if (typeof item === "string") return redactCanaries(item, canaries);
    if (Array.isArray(item)) return item.map(visit);
    if (item && typeof item === "object")
      return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, visit(child)]));
    return item;
  };
  return visit(value) as T;
}

/** Keep one complete line so a credential split across chunks cannot reach disk. */
export function redactingLog(write: (text: string) => void, canaries: readonly string[]) {
  let pending = "";
  return {
    push(chunk: string | Buffer) {
      pending += chunk.toString();
      const end = pending.lastIndexOf("\n");
      if (end >= 0) {
        write(redactText(pending.slice(0, end + 1), canaries));
        pending = pending.slice(end + 1);
      }
      if (pending.length > 1024 * 1024) pending = "[oversized diagnostic omitted]";
    },
    flush() {
      if (pending) write(redactText(pending, canaries));
      pending = "";
    },
  };
}
