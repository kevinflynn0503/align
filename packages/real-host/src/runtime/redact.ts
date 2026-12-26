/*
 * The Host's one redaction implementation. The pattern table and `Text`,
 * `Prose`, `EnvPairs`, `InputMap` are a port of Multica's `server/pkg/redact`
 * at v0.17.4 (62f74502cde24882c5cced6ee8d96310112c1274): same rules, same
 * order, same placeholders, except the brand token placeholder. The next sync
 * diffs upstream from that commit. On top come the exact secret values
 * ("canaries") a run knows about, and — for process/RPC diagnostics only —
 * Align's own prompt/cookie/session scrubbing. Every boundary that must not
 * leak a credential calls this module; nothing else keeps a pattern list.
 */

/** RE2's `\s` is ASCII `[\t\n\f\r ]`; JavaScript's also matches Unicode spaces. */
function re2(source: string, flags = ""): RegExp {
  let out = "";
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (c === "\\") {
      const next = source[++i];
      if (next === "s") out += inClass ? "\\t\\n\\f\\r " : "[\\t\\n\\f\\r ]";
      else if (next === "S" && !inClass) out += "[^\\t\\n\\f\\r ]";
      else out += c + next;
      continue;
    }
    if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    out += c;
  }
  return new RegExp(out, flags);
}

/** RE2 `(?i)` limited to the names, so the marker that follows stays case-sensitive. */
const anyCase = (s: string) => s.replace(/[A-Z]/g, (c) => `[${c}${c.toLowerCase()}]`);

interface Pattern {
  readonly re: RegExp;
  /** Replaces `re` in Prose. */
  readonly prose?: RegExp;
  readonly replacement: string;
}

const pattern = (source: string, replacement: string, flags = "", prose?: string): Pattern => ({
  re: re2(source, `g${flags}`),
  ...(prose ? { prose: re2(prose, `g${flags}`) } : {}),
  replacement,
});

/** Charcodes of `[A-Za-z0-9_]`, the ASCII word characters of `\b`. */
const isWord = (c: number) =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
/** RE2 `\s`. */
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13 && c !== 11);

const runEnd = (s: string, from: number, inRun: (c: number) => boolean) => {
  while (from < s.length && inRun(s.charCodeAt(from))) from++;
  return from;
};

/** Replace the matches `matchEnd(start)` finds, scanning starts left to right like a global regex. */
function replaceAt(
  s: string,
  starts: (from: number) => number,
  matchEnd: (start: number) => number,
  replacement: string,
): string {
  let out = "";
  let last = 0;
  for (let at = starts(0); at >= 0;) {
    const end = matchEnd(at);
    if (end < 0) {
      at = starts(at + 1);
      continue;
    }
    out += s.slice(last, at) + replacement;
    last = end;
    at = starts(end);
  }
  return last ? out + s.slice(last) : s;
}

// The rules below are hand-written matchers for upstream's regexes: RE2 is
// linear, but a backtracking engine retries each start of a long run, which
// made a few hundred KB of output take seconds.

/** `-----BEGIN[A-Z\s]*PRIVATE KEY-----.*?-----END[A-Z\s]*PRIVATE KEY-----`: a missing END is searched for once. */
const PEM_BEGIN = re2(String.raw`-----BEGIN[A-Z\s]*PRIVATE KEY-----`, "y");
const PEM_END = re2(String.raw`-----END[A-Z\s]*PRIVATE KEY-----`, "g");

function redactPem(s: string): string {
  let noEnd = false;
  return replaceAt(
    s,
    (from) => (noEnd ? -1 : s.indexOf("-----BEGIN", from)),
    (at) => {
      PEM_BEGIN.lastIndex = at;
      if (!PEM_BEGIN.test(s)) return -1;
      PEM_END.lastIndex = PEM_BEGIN.lastIndex;
      const end = PEM_END.exec(s);
      noEnd = !end;
      return end ? PEM_END.lastIndex : -1;
    },
    "[REDACTED PRIVATE KEY]",
  );
}

/**
 * `\bey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b`. The
 * class has no dot, so the first two segments are whole runs and every `ey`
 * in one run shares the same second and third segment, worked out once.
 */
const isJwtChar = (c: number) => isWord(c) || c === 45;

function redactJwt(s: string): string {
  let run = -1;
  let runTo = -1;
  let tail = -1;
  const tailEnd = (dot: number) => {
    if (s.charCodeAt(dot) !== 46) return -1;
    const second = dot + 1;
    const secondEnd = runEnd(s, second, isJwtChar);
    if (secondEnd - second < 10 || s.charCodeAt(secondEnd) !== 46) return -1;
    const third = secondEnd + 1;
    for (let q = runEnd(s, third, isJwtChar); q >= third + 10; q--)
      if (isWord(s.charCodeAt(q - 1)) !== (q < s.length && isWord(s.charCodeAt(q)))) return q;
    return -1;
  };
  return replaceAt(
    s,
    (from) => {
      for (let at = s.indexOf("ey", from); at >= 0; at = s.indexOf("ey", at + 1))
        if (at === 0 || !isWord(s.charCodeAt(at - 1))) return at;
      return -1;
    },
    (at) => {
      const first = at + 2;
      if (first < run || first > runTo) {
        run = first;
        runTo = runEnd(s, first, isJwtChar);
        tail = tailEnd(runTo);
      }
      return runTo - first >= 10 ? tail : -1;
    },
    "[REDACTED JWT]",
  );
}

/**
 * `(?i)(?:postgres(?:ql)?|…)://[^:/\s]*:(?<secret>[^@/\s]+(?:/[^@?#\s]*)?|/[^@?#\s]*)@`.
 * Each part stops at a fixed character, so a start has one possible end; the
 * path run, which can span many URLs, is measured once.
 */
const CONNECTION_SCHEMES = [
  ...["postgres", "postgresql", "mysql", "mariadb", "mongodb", "mongodb+srv"],
  ...["redis", "rediss", "amqp", "amqps"],
];
const isHostChar = (c: number) => c !== 58 && c !== 47 && !isSpace(c);
const isUserinfoChar = (c: number) => c !== 64 && c !== 47 && !isSpace(c);
const isPathChar = (c: number) => c !== 64 && c !== 63 && c !== 35 && !isSpace(c);

function redactConnectionStrings(s: string): string {
  let sep = -1;
  let path = -1;
  let pathTo = -1;
  const pathEnd = (from: number) => {
    if (from < path || from > pathTo) [path, pathTo] = [from, runEnd(s, from, isPathChar)];
    return pathTo;
  };
  const at = (i: number) => s.charCodeAt(i);
  return replaceAt(
    s,
    (from) => {
      for (sep = s.indexOf("://", from); sep >= 0; sep = s.indexOf("://", sep + 1))
        for (const name of CONNECTION_SCHEMES) {
          const start = sep - name.length;
          if (start >= from && s.slice(start, sep).toLowerCase() === name) return start;
        }
      return -1;
    },
    () => {
      const host = runEnd(s, sep + 3, isHostChar);
      if (at(host) !== 58) return -1;
      const secret = host + 1;
      let end = at(secret) === 47 ? pathEnd(secret + 1) : runEnd(s, secret, isUserinfoChar);
      if (end === secret) return -1;
      if (at(end) === 47) end = at(pathEnd(end + 1)) === 64 ? pathTo : end;
      return at(end) === 64 ? end + 1 : -1;
    },
    "[REDACTED CONNECTION STRING]@",
  );
}

type Rule = Pattern | ((s: string) => string);

// Checked in order; first match wins per position.
const PATTERNS: readonly Rule[] = [
  pattern(String.raw`\bAKIA[0-9A-Z]{16}\b`, "[REDACTED AWS KEY]"),
  pattern(
    String.raw`(?:aws_secret_access_key|secret_?access_?key)\s*[=:]\s*(?<secret>[A-Za-z0-9/+=]{40})`,
    "[REDACTED AWS SECRET]",
    "i",
  ),
  redactPem,
  pattern(String.raw`\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{36,255}\b`, "[REDACTED GITHUB TOKEN]"),
  pattern(String.raw`\bgithub_pat_[A-Za-z0-9_]{20,255}\b`, "[REDACTED GITHUB TOKEN]"),
  pattern(String.raw`\bsk-ant-[A-Za-z0-9_-]{20,}\b`, "[REDACTED API KEY]"),
  pattern(String.raw`\bsk-[A-Za-z0-9_-]{20,}\b`, "[REDACTED API KEY]"),
  pattern(String.raw`\bxox[bporase]-[A-Za-z0-9\-]{10,}\b`, "[REDACTED SLACK TOKEN]"),
  pattern(String.raw`\bxapp-[A-Za-z0-9-]{10,}\b`, "[REDACTED SLACK TOKEN]"),
  pattern(String.raw`\bglpat-[A-Za-z0-9_-]{20,}\b`, "[REDACTED GITLAB TOKEN]"),
  // Upstream's own token rule, under Align's runtime placeholder.
  pattern(
    String.raw`(?:\b|(\\[bfnrt]))(?<secret>(?:mat|mul|mdt|mcn)_[0-9a-fA-F]{40})\b`,
    "$1[REDACTED_ALIGN_RUNTIME_TOKEN]",
  ),
  pattern(
    String.raw`\b(?<secret>AIza[0-9A-Za-z_-]{35})([^0-9A-Za-z_-]|$)`,
    "[REDACTED GOOGLE API KEY]$2",
  ),
  pattern(String.raw`\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b`, "[REDACTED STRIPE KEY]"),
  redactJwt,
  pattern(
    String.raw`\bBearer\s+[A-Za-z0-9\-._~+/]+=*\b`,
    "Bearer [REDACTED]",
    "i",
    String.raw`\bBearer[ \t]+[A-Za-z0-9\-._~+/]{20,}=*`,
  ),
  redactConnectionStrings,
  pattern(String.raw`(?:\b|(\\[bfnrt]))(?<secret>npm_[0-9A-Za-z]{36})\b`, "$1[REDACTED_NPM_TOKEN]"),
  pattern(
    String.raw`(?:\b|(\\[bfnrt]))(?<secret>hf_(?:[A-Za-z0-9]{34}|[A-Za-z0-9]{40}))\b`,
    "$1[REDACTED_HUGGING_FACE_TOKEN]",
  ),
  pattern(
    String.raw`(?:\b|(\\[bfnrt]))(?<secret>xai-[0-9A-Za-z_]{80})\b`,
    "$1[REDACTED_XAI_API_KEY]",
  ),
  pattern(
    String.raw`(?:\b|(\\[bfnrt]))(?<secret>do[por]_v1_[0-9a-f]{64})\b`,
    "$1[REDACTED_DIGITALOCEAN_TOKEN]",
  ),
  pattern(
    String.raw`(?:\b|(\\[bfnrt]))(?<secret>shp(?:at|ca|pa|ua|rt|ss)_[0-9a-fA-F]{32})\b`,
    "$1[REDACTED_SHOPIFY_TOKEN]",
  ),
];

/** Variable names, or endings of names, whose value is masked whatever it looks like. */
const CREDENTIAL_NAMES =
  "API_KEY|API_SECRET|SECRET_KEY|SECRET|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|DATABASE_URL|DB_PASSWORD|DB_URL|REDIS_URL|PASSWORD|TOKEN";

/** Exactly the markers Text writes in place of a secret, case-sensitive. */
const MARKER = String.raw`\[REDACTED(?: (?:API KEY|AWS KEY|AWS SECRET|BASE64 SECRET|CONNECTION STRING|CREDENTIAL|DEPTH LIMIT|GITHUB TOKEN|GITLAB TOKEN|GOOGLE API KEY|JWT|PRIVATE KEY|SLACK TOKEN|STRIPE KEY|URL CREDENTIALS)|_ALIGN_RUNTIME_TOKEN|_HUGGING_FACE_TOKEN|_NPM_TOKEN|_XAI_API_KEY|_DIGITALOCEAN_TOKEN|_SHOPIFY_TOKEN)?\]`;
const EXACT_MARKER = new RegExp(`^(?:${MARKER})$`);
const isMarker = (value: string) => EXACT_MARKER.test(value);

const CREDENTIAL = "[REDACTED CREDENTIAL]";

// Runs last so specific rules can label credentials first. A value is kept
// only when it is exactly a marker: `PASSWORD=[REDACTED hunter2]` is masked.
const CREDENTIAL_ASSIGNMENT = re2(
  String.raw`(\b[A-Za-z0-9_]*(?:${anyCase(CREDENTIAL_NAMES)})\s*[=:]\s*)(?:(["']?)(${MARKER})(\S*)|\S+)`,
  "g",
);

function maskAssignments(s: string): string {
  return s.replace(
    CREDENTIAL_ASSIGNMENT,
    (match, assignment: string, quote?: string, marker?: string, suffix?: string) =>
      !quote && marker && !suffix ? match : assignment + CREDENTIAL,
  );
}

// ---- EnvPairs (env.go) ----

const CREDENTIAL_ENV_NAME = new RegExp(`^[A-Za-z0-9_]*(?:${CREDENTIAL_NAMES})$`, "i");

function maskEnvValue(name: string, value: string): string {
  return value !== "" && CREDENTIAL_ENV_NAME.test(name) && !isMarker(value) ? CREDENTIAL : value;
}

interface EnvSyntax {
  /** Groups: the whole field, its key, then one scalar group per quoting style. */
  readonly field: RegExp;
  readonly toValue: RegExp;
  readonly toName: RegExp;
  readonly toChanged: RegExp;
}

/**
 * A viewer's line prefix after its blanks: a listing's number, or a grep path
 * and line number; never empty. Upstream's `[^\s:"\\]*[./]` is split at the
 * first `[./]` here, and the gaps below fold the blanks before a label, and a
 * missing label, into their own whitespace: the same languages, but adjacent
 * `\s*[ \t]*\s*` backtracked cubically on a long blank run.
 */
const DIGITS_LABEL = String.raw`\d+(?:→|\t|\\+t)`;
const PATH_LABEL = String.raw`[^\s:"\\./]*[./][^\s:"\\]*[^\s:"\\+-][:-]`;
const LINE_NUMBER = String.raw`\d+[:-]`;
const LINE_LABEL = `(?:${DIGITS_LABEL}(?:${PATH_LABEL})?(?:${LINE_NUMBER})?|${PATH_LABEL}(?:${LINE_NUMBER})?|${LINE_NUMBER})`;

/** Syntaxes for text encoded as a JSON string `depth` times. */
function envSyntaxes(depth: number): EnvSyntax[] {
  const backslash = "\\\\".repeat(1 << depth);
  const quote = "\\\\".repeat((1 << depth) - 1) + '"';
  let newline = String.raw`\r?\n`;
  let space = String.raw`\s*`;
  let escape = "";
  if (depth > 0) {
    const esc = "\\\\".repeat(1 << (depth - 1));
    newline = `(?:${esc}r)?${esc}n`;
    space = String.raw`(?:\s|${esc}[rnt])*`;
    escape = String.raw`|\\{1,${(1 << depth) - 1}}[^"\\nr]`;
  }
  const char = (except: string) => String.raw`(?:[^"\\${except}]|${backslash}|${quote}${escape})`;
  const quoted =
    quote +
    String.raw`((?:[^"\\\r\n]|${backslash}(?:${backslash}|${quote}|[^"\\\r\n])${escape})*)\\*(?:"|$)`;
  const word = char(String.raw`\s`) + "*";
  const plain = String.raw`((?:[^\s'"\\#|>]|${backslash})${word}(?:[ \t]+${char(String.raw`\s#`)}${word})*)`;
  const gap = (source: string) => re2(`^${source}$`);
  const comma = `${space},${space}(?:${LINE_LABEL}[+-]?${space}|[+-]${space})?`;
  const line = String.raw`[ \t]*(?:#${char(String.raw`\r\n`)}*)?${newline}[ \t]*`;
  return [
    {
      field: re2(`(${quote}(name|value)${quote}${space}:${space}${quoted})`, "gd"),
      toValue: gap(comma),
      toName: gap(comma),
      toChanged: gap(`${space}(?:,${space})?(?:${LINE_LABEL})?\\+${space}`),
    },
    {
      // `(?<![^\n])` is RE2's `(?m:^)`.
      field: re2(
        String.raw`(?:(?<![^\n])|[^\w.\\-]|\\[nt])[+-]?((?:${quote}|')?(name|value)(?:${quote}|')?[ \t]*:[ \t]*(?:${quoted}|'((?:${char(String.raw`'\r\n`)}|'')*)'|${plain}))`,
        "gd",
      ),
      toValue: gap(
        String.raw`${line}(?:${LINE_LABEL}(?:\+?[ \t]*|-(?:[ \t]{2,})?)|\+[ \t]*|-(?:[ \t]{2,})?)?`,
      ),
      toName: gap(String.raw`${line}(?:${LINE_LABEL}(?:\+?[ \t]*|-)|\+[ \t]*|-)?`),
      toChanged: gap(String.raw`${line}(?:${LINE_LABEL})?\+[ \t]*`),
    },
  ];
}

const ENV_SYNTAXES = [envSyntaxes(0), envSyntaxes(1), envSyntaxes(2)];

function maskEnvSyntax(s: string, x: EnvSyntax): string {
  const fields = [...s.matchAll(x.field)].map((m) => {
    const at = m.indices!;
    let scalar: readonly [number, number] = [0, 0];
    for (let i = 3; i < at.length; i++) if (at[i]) scalar = at[i]!;
    const isName = m[2] === "name";
    return {
      start: at[1]![0],
      end: at[1]![1],
      scalar,
      isName,
      credential: isName && CREDENTIAL_ENV_NAME.test(s.slice(scalar[0], scalar[1])),
    };
  });
  const adjacent = (gap: RegExp, i: number) =>
    gap.test(s.slice(fields[i]!.end, fields[i + 1]!.start));
  const secret = fields.map(() => false);
  fields.forEach((f, i) => {
    if (!f.credential) return;
    const next = i + 1;
    if (next < fields.length && !fields[next]!.isName && adjacent(x.toValue, i)) {
      secret[next] = true;
      if (next + 1 < fields.length && !fields[next + 1]!.isName && adjacent(x.toChanged, next))
        secret[next + 1] = true;
    }
    const prev = i - 1;
    if (prev >= 0 && !fields[prev]!.isName && adjacent(x.toName, prev)) {
      secret[prev] = true;
      if (prev > 0 && !fields[prev - 1]!.isName && adjacent(x.toChanged, prev - 1))
        secret[prev - 1] = true;
    }
  });
  let out = "";
  let last = 0;
  fields.forEach((f, i) => {
    const [start, end] = f.scalar;
    if (!secret[i] || start === end || isMarker(s.slice(start, end))) return;
    out += s.slice(last, start) + CREDENTIAL;
    last = end;
  });
  return out + s.slice(last);
}

/** Mask credential values in adjacent name/value fields (YAML, JSON, JSON in JSON). */
function envPairs(s: string): string {
  if (!s.includes("name") || !s.includes("value")) return s;
  for (const [depth, syntaxes] of ENV_SYNTAXES.entries()) {
    if (!s.includes("\\".repeat(depth))) break;
    for (const syntax of syntaxes) s = maskEnvSyntax(s, syntax);
  }
  return s;
}

// ---- Prose (prose.go) ----

const PROSE_ASSIGNMENT = new RegExp(String.raw`(["']?)\b[A-Z0-9_]*(?:${CREDENTIAL_NAMES})=`);
const PROSE_NAME_ONLY = /^["'](?:\W|$)/;
const PROSE_QUOTED_VALUE = /^(?:"(?:[^"\\\r\n]|\\[^\n])+"|'[^'\r\n]+')/;
const PROSE_HARMLESS = new RegExp(String.raw`^(?:${MARKER}|<[A-Za-z][A-Za-z _-]*>)`);
const PROSE_HTML_TAG = /^<(?:br\b|\/[a-z][a-z0-9]*>)/i;

function maskProseAssignments(s: string): string {
  let out = "";
  let open = "";
  for (;;) {
    const m = PROSE_ASSIGNMENT.exec(s);
    if (!m) return out + s;
    const end = m.index + m[0].length;
    const name = s.slice(0, end);
    const quote = m[1]!;
    const rest = s.slice(end);
    open = openDelimiters(open, name);
    out += name;
    let n = 0;
    let closers = open + quote;
    let noValue = rest.startsWith("="); // NAME== compares
    if (quote && rest.startsWith(quote)) {
      noValue = PROSE_NAME_ONLY.test(rest);
      closers = open;
    }
    if (!noValue) n = proseValueLen(rest, closers);
    const value = rest.slice(0, n);
    out += n === 0 || PROSE_HARMLESS.exec(value)?.[0] === value ? value : CREDENTIAL;
    s = rest.slice(n);
  }
}

/** The closing delimiters still awaited on the last line, given those it started with. */
function openDelimiters(open: string, s: string): string {
  for (const c of s) {
    const j = open.lastIndexOf(c);
    if (j >= 0) open = open.slice(0, j);
    else if (c === "\n") open = "";
    else {
      const k = "`([<".indexOf(c);
      if (k >= 0 && open.length < 16) open += "`)]>"[k];
    }
  }
  return open;
}

function proseValueLen(s: string, closers: string): number {
  let n = PROSE_QUOTED_VALUE.exec(s)?.[0].length ?? 0;
  const stops = " \t\r\n\\<[" + closers;
  for (;;) {
    while (n < s.length && !stops.includes(s[n]!)) n++;
    if (n >= s.length) return s.length;
    const c = s[n]!;
    if (c === "\\") {
      n++;
      if (n < s.length && ("\\" + closers).includes(s[n]!)) n++;
    } else if (c === "<" || c === "[") {
      if (PROSE_HTML_TAG.test(s.slice(n))) return n;
      n += Math.max(1, PROSE_HARMLESS.exec(s.slice(n))?.[0].length ?? 0);
    } else return n;
  }
}

// ---- base64 (redact.go) ----

// `cat .env | base64` hides a secret from every pattern, so long base64 runs
// are decoded and scanned too.
const BASE64_RUN = /[A-Za-z0-9+/_-]{20,}(?:\r?\n[A-Za-z0-9+/_-]{4,})*={0,2}/g;
const BASE64_PLACEHOLDER = "[REDACTED BASE64 SECRET]";
const MAX_BASE64_DEPTH = 2;
const MIN_BASE64_RUN = 24;
const MAX_BASE64_RUN = 1 << 20;
const MIN_BASE64_TEXT = 12;

function base64HidesSecret(run: string, depth: number, prose: boolean): boolean {
  let compact = run.replace(/[\r\n]/g, "").replace(/=+$/, "");
  if (compact.length < MIN_BASE64_RUN || compact.length > MAX_BASE64_RUN) return false;
  if (!/[A-Z]/.test(compact) || !/[a-z]/.test(compact)) return false;
  compact = compact.replaceAll("-", "+").replaceAll("_", "/");
  for (let shift = 0; shift < 4; shift++) {
    let body = compact.slice(shift);
    body = body.slice(0, body.length - (body.length % 4));
    if (textHidesSecret(Buffer.from(body, "base64"), depth, prose)) return true;
  }
  return false;
}

/** Go's `utf8.DecodeRune`: the code point and its length, or U+FFFD and 1 when invalid. */
function decodeRune(b: Buffer, i: number): readonly [number, number] {
  const c = b[i]!;
  if (c < 0x80) return [c, 1];
  const invalid = [0xfffd, 1] as const;
  let need: number;
  let cp: number;
  let lo = 0x80;
  let hi = 0xbf;
  if (c >= 0xc2 && c <= 0xdf) [need, cp] = [1, c & 0x1f];
  else if (c >= 0xe0 && c <= 0xef) {
    [need, cp] = [2, c & 0x0f];
    if (c === 0xe0) lo = 0xa0;
    if (c === 0xed) hi = 0x9f;
  } else if (c >= 0xf0 && c <= 0xf4) {
    [need, cp] = [3, c & 0x07];
    if (c === 0xf0) lo = 0x90;
    if (c === 0xf4) hi = 0x8f;
  } else return invalid;
  for (let k = 1; k <= need; k++) {
    const next = b[i + k];
    if (next === undefined || next < (k === 1 ? lo : 0x80) || next > (k === 1 ? hi : 0xbf))
      return invalid;
    cp = (cp << 6) | (next & 0x3f);
  }
  return [cp, need + 1];
}

/** Scan each stretch of printable UTF-8 text in `b`; junk bytes split stretches. */
function textHidesSecret(b: Buffer, depth: number, prose: boolean): boolean {
  let start = 0;
  for (let i = 0; i <= b.length;) {
    let size = 1;
    if (i < b.length) {
      const [r, n] = decodeRune(b, i);
      size = n;
      const valid = r !== 0xfffd || n > 1;
      if (valid && (r >= 0x20 || r === 0x0a || r === 0x0d || r === 0x09) && r !== 0x7f) {
        i += size;
        continue;
      }
    }
    if (i - start >= MIN_BASE64_TEXT) {
      const text = b.subarray(start, i).toString("utf8");
      if (scan(text, depth + 1, prose) !== text) return true;
    }
    i += size;
    start = i;
  }
  return false;
}

/** Upstream `redactText`: Text when `prose` is false, Prose when true. */
function scan(s: string, depth: number, prose: boolean): string {
  for (const p of PATTERNS)
    s =
      typeof p === "function" ? p(s) : s.replace(prose && p.prose ? p.prose : p.re, p.replacement);
  s = envPairs(s);
  s = prose ? maskProseAssignments(s) : maskAssignments(s);
  if (depth >= MAX_BASE64_DEPTH) return s;
  return s.replace(BASE64_RUN, (run) =>
    base64HidesSecret(run, depth, prose) ? BASE64_PLACEHOLDER : run,
  );
}

// ---- InputMap (redact.go) ----

/** Tool inputs nest by the daemon's choice; below this the value is dropped, not passed raw. */
const MAX_REDACT_DEPTH = 32;
const DEPTH_LIMIT = "[REDACTED DEPTH LIMIT]";

function redactMap(m: Record<string, unknown>, depth: number): Record<string, unknown> {
  if (depth >= MAX_REDACT_DEPTH) return { _: DEPTH_LIMIT };
  return Object.fromEntries(
    Object.entries(m).map(([key, child]) => {
      if (key === "value" && typeof child === "string")
        child = maskEnvValue(typeof m.name === "string" ? m.name : "", child);
      return [key, redactInputValue(child, depth + 1)];
    }),
  );
}

function redactInputValue(v: unknown, depth: number): unknown {
  if (depth >= MAX_REDACT_DEPTH) return DEPTH_LIMIT;
  if (typeof v === "string") return scan(v, 0, false);
  if (Array.isArray(v)) return v.map((item) => redactInputValue(item, depth + 1));
  if (v && typeof v === "object") return redactMap(v as Record<string, unknown>, depth);
  return v;
}

// ---- Align: canaries and diagnostics ----

/** Align-only: values that are not secret-shaped but must not enter a diagnostic. */
const DIAGNOSTIC_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/(\bprompt\s*[=:]\s*)[\s\S]*/i, "$1[REDACTED]"],
  [/([?&](?:token|secret|password|api[_-]?key|authorization|session)=)[^&#\s]+/gi, "$1[REDACTED]"],
  [/(\bcookie\s*:\s*)[^\r\n]+/gi, "$1[REDACTED]"],
];

const MARK = "[REDACTED]";

const DIAGNOSTIC_KEY =
  /("(?:userToken|token|secret|password|apiKey|privateKey|authorization|cookie|prompt|session(?:Id)?)"\s*:\s*)"/gi;
const isLineTerminator = (c: number) => c === 10 || c === 13 || c === 0x2028 || c === 0x2029;

/**
 * `KEY"(?:\\.|[^"])*"` → `KEY"[REDACTED]"`. Both branches take a backslash,
 * so the regex backtracks exponentially on an unclosed string; `close[i]` is
 * where its first-found closing quote lies when the string body starts at `i`.
 */
function maskDiagnosticKeys(s: string): string {
  let close: Int32Array | undefined;
  const closing = () => {
    const ends = new Int32Array(s.length + 2).fill(-1);
    for (let i = s.length - 1; i >= 0; i--) {
      const c = s.charCodeAt(i);
      if (c === 34) ends[i] = i + 1;
      else {
        const escaped =
          c === 92 && i + 1 < s.length && !isLineTerminator(s.charCodeAt(i + 1))
            ? ends[i + 2]!
            : -1;
        ends[i] = escaped >= 0 ? escaped : ends[i + 1]!;
      }
    }
    return ends;
  };
  let out = "";
  let last = 0;
  DIAGNOSTIC_KEY.lastIndex = 0;
  for (let m; (m = DIAGNOSTIC_KEY.exec(s));) {
    close ??= closing();
    const end = close[DIAGNOSTIC_KEY.lastIndex]!;
    if (end < 0) {
      DIAGNOSTIC_KEY.lastIndex = m.index + 1;
      continue;
    }
    out += s.slice(last, m.index) + m[1] + `"${MARK}"`;
    last = DIAGNOSTIC_KEY.lastIndex = end;
  }
  return out + s.slice(last);
}

const DIAGNOSTIC_NAME =
  /^(?:[A-Z][A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)|userToken|api[_-]?key|private[_-]?key|x-align-token|authorization|session(?:Id)?)$/i;
const DIAGNOSTIC_FIXED_NAME_LENGTHS = [6, 7, 9, 10, 11, 13];
const DIAGNOSTIC_VALUE = /(\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/y;
const isNameChar = (c: number) => isWord(c) || c === 45;
const isLetter = (c: number) => (c | 32) >= 97 && (c | 32) <= 122;

/**
 * `(DIAGNOSTIC_NAME\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)` → `$1[REDACTED]`,
 * after the vendored table, so `Authorization: Bearer x` loses the bearer value,
 * not just the word. A name has no `\b` and ends where its run of name
 * characters does, so each run is checked once at the few starts that can match.
 */
function maskDiagnosticAssignments(s: string): string {
  let out = "";
  let last = 0;
  for (let i = 0; i < s.length;) {
    if (!isNameChar(s.charCodeAt(i))) {
      i++;
      continue;
    }
    const run = i;
    const end = (i = runEnd(s, i, isNameChar));
    let letter = end;
    while (letter > run && s.charCodeAt(letter - 1) !== 45) letter--;
    while (letter < end && !isLetter(s.charCodeAt(letter))) letter++;
    const from = [letter, ...DIAGNOSTIC_FIXED_NAME_LENGTHS.map((n) => end - n)]
      .filter((p) => p >= run)
      .sort((a, b) => a - b)
      .find((p) => DIAGNOSTIC_NAME.test(s.slice(p, end)));
    if (from === undefined) continue;
    DIAGNOSTIC_VALUE.lastIndex = end;
    const value = DIAGNOSTIC_VALUE.exec(s);
    if (!value) continue;
    out += s.slice(last, end) + value[1] + MARK;
    last = i = DIAGNOSTIC_VALUE.lastIndex;
  }
  return out + s.slice(last);
}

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

/** Upstream `Text`, after the known secret values: agent output, tool output, errors, logs. */
export function redactText(text: string, canaries: readonly string[] = []): string {
  return scan(redactCanaries(text, canaries), 0, false);
}

/** Upstream `Prose`, after the known secret values: a reply people read as Markdown. */
export function redactProse(text: string, canaries: readonly string[] = []): string {
  return scan(redactCanaries(text, canaries), 0, true);
}

/** Upstream `InputMap` over any decoded JSON value: every nested string through `Text`. */
export function redactInput(value: unknown, canaries: readonly string[] = []): unknown {
  return redactInputValue(redactValue(value, canaries), 0);
}

/** Process/RPC diagnostics: everything `redactText` does, plus prompt/cookie/session values. */
export function redactDiagnosticText(value: unknown, canaries: readonly string[] = []): string {
  const text = value instanceof Error ? value.message : String(value);
  const early = scrub(maskDiagnosticKeys(redactCanaries(text, canaries)), DIAGNOSTIC_PATTERNS);
  return maskDiagnosticAssignments(redactText(early, canaries));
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
