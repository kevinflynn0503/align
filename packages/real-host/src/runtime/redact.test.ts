import { describe, expect, test } from "vitest";

import { redactDiagnosticText, redactInput, redactProse, redactText } from "./redact.js";

// Cases follow upstream server/pkg/redact tests at v0.17.4. Fixtures are split
// so no complete credential sits in the source.
const asm = (...parts: string[]) => parts.join("");
const hex = (n: number) => "0123456789abcdef".repeat(8).slice(0, n);
const b64 = (s: string) => Buffer.from(s).toString("base64");

const shapes: readonly (readonly [string, string, string])[] = [
  ["aws key", asm("AKIA", "IOSFODNN7EXAMPLE"), "[REDACTED AWS KEY]"],
  [
    "aws secret",
    asm("aws_secret_access_key = ", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"),
    "[REDACTED AWS SECRET]",
  ],
  [
    "pem",
    asm("-----BEGIN RSA ", "PRIVATE KEY-----\nMIIEow\n-----END RSA ", "PRIVATE KEY-----"),
    "[REDACTED PRIVATE KEY]",
  ],
  ["github", asm("ghp_", "abcdefghijklmnopqrstuvwxyz0123456789AB"), "[REDACTED GITHUB TOKEN]"],
  ["github fine", asm("github_", "pat_", "11ABCDE0Q0abcdefghijkl_MNOP"), "[REDACTED GITHUB TOKEN]"],
  ["anthropic", asm("sk-", "ant-", "abcdefghijklmnopqrstuvwxyz"), "[REDACTED API KEY]"],
  ["openai", asm("sk-", "proj-abc123def456ghi789jkl012"), "[REDACTED API KEY]"],
  ["slack", asm("xox", "b-123456789012-AbCdEfGhIjKl"), "[REDACTED SLACK TOKEN]"],
  ["slack app", asm("xa", "pp-1-A0000000000-abcdef"), "[REDACTED SLACK TOKEN]"],
  ["gitlab", asm("glpat-", "AbCdEfGhIjKlMnOpQrStUvWx"), "[REDACTED GITLAB TOKEN]"],
  ["runtime token", asm("mdt_", hex(40)), "[REDACTED_ALIGN_RUNTIME_TOKEN]"],
  ["google", asm("AIza", "SyB1cD3fGhIjKlMnOpQrStUvWxYz012345-"), "[REDACTED GOOGLE API KEY]"],
  ["stripe", asm("rk_", "live_", "51Abcdef0000000000000000"), "[REDACTED STRIPE KEY]"],
  ["jwt", asm("eyJ", "hbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.abcdefghijklm"), "[REDACTED JWT]"],
  ["bearer", asm("Authorization: Bearer ", "abcdefghijklmnopqrstuvwxyz"), "Bearer [REDACTED]"],
  ["connection", asm("rediss://:", "Pa55word", "@cache:6380"), "[REDACTED CONNECTION STRING]@"],
  ["npm", asm("npm_", "0123456789abcdefghijklmnopqrstuvwxyz"), "[REDACTED_NPM_TOKEN]"],
  [
    "hugging face",
    asm("hf_", "abcdefghijklmnopqrstuvwxyzABCDEFGH"),
    "[REDACTED_HUGGING_FACE_TOKEN]",
  ],
  ["xai", asm("xai-", "A1b2".repeat(20)), "[REDACTED_XAI_API_KEY]"],
  ["digitalocean", asm("dop_", "v1_", hex(64)), "[REDACTED_DIGITALOCEAN_TOKEN]"],
  ["shopify", asm("shp", "at_", hex(32)), "[REDACTED_SHOPIFY_TOKEN]"],
  ["assignment", "PGPASSWORD=hunter2", "PGPASSWORD=[REDACTED CREDENTIAL]"],
  [
    "base64",
    b64(asm("GH=ghp_", "abcdefghijklmnopqrstuvwxyz0123456789AB\n")),
    "[REDACTED BASE64 SECRET]",
  ],
];

describe.each(["Text", "Prose"] as const)("%s", (kind) => {
  const redact = kind === "Text" ? redactText : redactProse;
  test.each(shapes)("masks %s", (_name, secret, placeholder) => {
    const got = redact(`before ${secret} after`);
    expect(got).toContain(placeholder);
    expect(got).toMatch(/^before .* after$/);
    expect(got).not.toContain(secret);
  });
});

test("ordinary words, paths, hashes, ids and JSON keys pass through Text", () => {
  for (const text of [
    "The token is passed to the session; see the password reset flow.",
    "packages/real-host/src/runtime/redact.ts:42",
    "commit 62f74502cde24882c5cced6ee8d96310112c1274",
    "run 3f2b8c1e-9d4a-4b7e-8f21-6a5c0d9e7b13",
    "model claude-sonnet-4-6 and gpt-5.1-codex",
    '{"name":"PORT","value":"80","tokenCount":12}',
    "pk_live_51Abcdef0000000000000000 is publishable",
    "postgres://localhost:5432/app?email=alice@example.com",
    "npm_config_registry=https://registry.npmjs.org/",
  ])
    expect(redactText(text)).toBe(text);
});

test("Prose keeps URL parameters, code and placeholders that Text masks", () => {
  for (const text of [
    "[Join](https://example.com/add?link_token=abc123def456)",
    'token := r.Header.Get("X-Token")',
    "send it as a Bearer token in the Authorization header",
    "DB_PASSWORD=<your-password>",
  ]) {
    expect(redactProse(text)).toBe(text);
    expect(redactText(text)).not.toBe(text);
  }
  expect(redactProse('Set `DB_PASSWORD="p@ss[1]"` first')).toBe(
    "Set `DB_PASSWORD=[REDACTED CREDENTIAL]` first",
  );
});

test("credential name/value pairs are masked in YAML, JSON and JSON-in-JSON", () => {
  const yaml = "env:\n- name: APP_SECRET\n  value: fake-a\n- name: PORT\n  value: 80\n";
  expect(redactText(yaml)).toBe(
    "env:\n- name: APP_SECRET\n  value: [REDACTED CREDENTIAL]\n- name: PORT\n  value: 80\n",
  );
  const json = '[{"name":"APP_TOKEN","value":"fake value"},{"name":"PORT","value":"80"}]';
  const masked = json.replace("fake value", "[REDACTED CREDENTIAL]");
  expect(redactText(json)).toBe(masked);
  expect(redactText(JSON.stringify(json))).toBe(JSON.stringify(masked));
  expect(redactText("- name: TOKEN_COUNT\n  value: 2")).toBe("- name: TOKEN_COUNT\n  value: 2");
});

test("tool input is masked at every depth without touching the original", () => {
  const input = {
    env: [
      { name: "APP_SECRET", value: "fake" },
      { name: "PORT", value: "80" },
    ],
    changes: [{ path: ".env", diff: "+API_KEY=abc123" }],
    argv: ["curl", "-H", asm("Authorization: Bearer ", "abcdefghijklmnop")],
    count: 3,
  };
  expect(redactInput(input)).toEqual({
    env: [
      { name: "APP_SECRET", value: "[REDACTED CREDENTIAL]" },
      { name: "PORT", value: "80" },
    ],
    changes: [{ path: ".env", diff: "+API_KEY=[REDACTED CREDENTIAL]" }],
    argv: ["curl", "-H", "Authorization: Bearer [REDACTED]"],
    count: 3,
  });
  expect(input.env[0]!.value).toBe("fake");
  let deep: unknown = "x";
  for (let i = 0; i < 40; i++) deep = { child: deep };
  expect(JSON.stringify(redactInput(deep))).toContain("[REDACTED DEPTH LIMIT]");
});

test("exact secret values are replaced before the patterns", () => {
  expect(redactText('seen "plain-canary-value-1" here', ["plain-canary-value-1"])).toBe(
    'seen "[REDACTED]" here',
  );
  expect(redactInput({ note: "plain-canary-value-1" }, ["plain-canary-value-1"])).toEqual({
    note: "[REDACTED]",
  });
});

// Expected values are upstream Go's output for the same input.
test("rules without a plain regex keep upstream's matches", () => {
  const jwt = asm("eyJ", "abcdefghij.abcdefghij.abcdefghij");
  const cases: readonly (readonly [string, string])[] = [
    [
      asm("postgres://u:", "p/w@h postgresql://u:x@h"),
      "[REDACTED CONNECTION STRING]@h ".repeat(2).trim(),
    ],
    [
      asm("MONGODB+SRV://:", "/p@ss@h,mysql://h:1/db?u=a@b"),
      "[REDACTED CONNECTION STRING]@ss@h,mysql://h:1/db?u=a@b",
    ],
    [asm("redis://a:", "b@c@d"), "[REDACTED CONNECTION STRING]@c@d"],
    [`${jwt}-${jwt}`, "[REDACTED JWT].abcdefghij.abcdefghij"],
    [`x-${jwt}--`, "x-[REDACTED JWT]--"],
    [
      asm("-----BEGIN PRIVATE ", "KEY-----a-----END PRIVATE KEY-----END PRIVATE KEY-----"),
      "[REDACTED PRIVATE KEY]END PRIVATE KEY-----",
    ],
    [
      '{"name": "API_TOKEN",   \n  "value": "abc"}',
      '{"name": "API_TOKEN",   \n  "value": "[REDACTED CREDENTIAL]"}',
    ],
    [
      "- name: API_TOKEN\n12→    value: abc",
      "- name: API_TOKEN\n12→    value: [REDACTED CREDENTIAL]",
    ],
  ];
  for (const [text, want] of cases) expect(redactText(text)).toBe(want);
});

test("long single-line output is redacted in linear time", () => {
  const urls = Array.from({ length: 8000 }, (_, i) => ({
    url: `postgres://db-${i}.internal:5432/app_${i}`,
  }));
  const slow = [
    Array.from({ length: 30000 }, (_, i) => `key-eyebrow-${i}`).join("-"),
    "-ey".repeat(100_000),
    JSON.stringify(urls),
    "postgres://a:".repeat(50_000),
    `"name": "API_TOKEN",${" ".repeat(100_000)}x"value": "abc"`,
  ];
  const secret = asm(
    " rediss://:",
    "Pa55word",
    "@cache ",
    "eyJ",
    "hbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.abcdefghijklm",
  );
  for (const text of slow) {
    const started = performance.now();
    const got = redactText(text + secret);
    expect(performance.now() - started).toBeLessThan(1500);
    expect(got).toBe(`${text} [REDACTED CONNECTION STRING]@cache [REDACTED JWT]`);
  }
  for (const text of [`{"prompt": "C:${"\\a".repeat(5000)}`, "a".repeat(200_000) + "=x"]) {
    const started = performance.now();
    redactDiagnosticText(text);
    expect(performance.now() - started).toBeLessThan(1500);
  }
});
