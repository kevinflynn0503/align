import { zipSync, strToU8 } from "fflate";
import { expect, test } from "vitest";
import { readSkillArchive } from "./sources.js";
import { treeFromFiles } from "./skill-tree.js";
const main = "---\nname: review\ndescription: Review\n---\nBody\n";
test("a directory-shaped ZIP becomes the same complete tree and rejects traversal and multiple Skills", () => {
  const tree = readSkillArchive(
    zipSync({ "review/SKILL.md": strToU8(main), "review/docs/help.md": strToU8("help") }),
  );
  expect(tree.revision).toBe(
    treeFromFiles(
      new Map([
        ["SKILL.md", Buffer.from(main)],
        ["docs/help.md", Buffer.from("help")],
      ]),
    ).revision,
  );
  expect([...tree.files.keys()].sort()).toEqual(["SKILL.md", "docs/help.md"]);
  expect(() =>
    readSkillArchive(zipSync({ "SKILL.md": strToU8(main), "../escape": strToU8("bad") })),
  ).toThrow(/invalid path|leaves/);
  expect(() =>
    readSkillArchive(zipSync({ "one/SKILL.md": strToU8(main), "two/SKILL.md": strToU8(main) })),
  ).toThrow(/one Skill/);
});
test("ZIP symlinks and decompression bombs fail before installation", () => {
  const data = zipSync({
    "SKILL.md": strToU8(main),
    link: [strToU8("target"), { os: 3, attrs: 0o120777 << 16 }],
  });
  expect(() => readSkillArchive(data)).toThrow(/link|special/);
  const huge = zipSync({ "SKILL.md": strToU8(main), huge: new Uint8Array(9 * 1024 * 1024) });
  expect(() => readSkillArchive(huge)).toThrow(/size limit/);
});

test("ClawHub pins every file request to the reviewed release and rejects unsupported URL hosts", async () => {
  const { captureSkillSource } = await import("./sources.js");
  const { vi } = await import("vitest");
  const requests: string[] = [];
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(String(input));
    requests.push(url.href);
    if (url.pathname.endsWith("/versions/1.2.3"))
      return new Response(
        JSON.stringify({ version: { files: [{ path: "SKILL.md" }, { path: "docs/help.md" }] } }),
      );
    if (url.pathname.endsWith("/file"))
      return new Response(url.searchParams.get("path") === "SKILL.md" ? main : "help");
    return new Response(JSON.stringify({ skill: { tags: { latest: "1.2.3" } } }));
  });
  try {
    const tree = await captureSkillSource({ type: "url", url: "https://clawhub.ai/owner/review" });
    expect(tree.sourceVersion).toBe("1.2.3");
    expect(tree.files.get("docs/help.md")?.toString()).toBe("help");
    expect(
      requests
        .filter((url) => new URL(url).pathname.endsWith("/file"))
        .every((url) => new URL(url).searchParams.get("version") === "1.2.3"),
    ).toBe(true);
    await expect(
      captureSkillSource({ type: "url", url: "https://github.com.evil.invalid/owner/repo" }),
    ).rejects.toThrow(/Supported sources/);
    expect(requests).toHaveLength(4);
  } finally {
    fetcher.mockRestore();
  }
});

test("GitHub refs with slashes and Skills.sh slugs capture committed files without running checkout hooks", async () => {
  const fs = await import("node:fs/promises"),
    { tmpdir } = await import("node:os"),
    { join } = await import("node:path"),
    { promisify } = await import("node:util"),
    { execFile } = await import("node:child_process"),
    { vi } = await import("vitest");
  const root = await fs.mkdtemp(join(tmpdir(), "align-skill-urls-")),
    repo = join(root, "repo"),
    hooks = join(root, "hooks"),
    marker = join(root, "hook-ran");
  const git = promisify(execFile);
  try {
    await fs.mkdir(join(repo, "skills/one"), { recursive: true });
    await fs.mkdir(join(repo, "skills/two"), { recursive: true });
    await fs.mkdir(hooks);
    await fs.writeFile(
      join(repo, "skills/one/SKILL.md"),
      main.replace("name: review", "name: one"),
    );
    await fs.writeFile(
      join(repo, "skills/two/SKILL.md"),
      main.replace("name: review", "name: two"),
    );
    await git("git", ["init", "-q", repo]);
    await git("git", ["-C", repo, "config", "user.name", "Fixture"]);
    await git("git", ["-C", repo, "config", "user.email", "fixture@example.invalid"]);
    await git("git", ["-C", repo, "add", "."]);
    await git("git", ["-C", repo, "commit", "-qm", "fixture"]);
    await git("git", ["-C", repo, "branch", "branch/with/slash"]);
    await fs.writeFile(
      join(hooks, "post-checkout"),
      `#!/bin/sh\nprintf ran > '${marker.replaceAll("'", "'\\''")}'\n`,
      { mode: 0o755 },
    );
    vi.stubEnv("GIT_CONFIG_COUNT", "2");
    vi.stubEnv("GIT_CONFIG_KEY_0", `url.file://${repo}.insteadOf`);
    vi.stubEnv("GIT_CONFIG_VALUE_0", "https://github.com/acme/skills.git");
    vi.stubEnv("GIT_CONFIG_KEY_1", "core.hooksPath");
    vi.stubEnv("GIT_CONFIG_VALUE_1", hooks);
    const { captureSkillSource } = await import("./sources.js");
    const github = await captureSkillSource({
      type: "url",
      url: "https://github.com/acme/skills/tree/branch/with/slash/skills/one",
    });
    const directory = await captureSkillSource({
      type: "url",
      url: "https://skills.sh/acme/skills/one",
    });
    expect(github.name).toBe("one");
    expect(directory.revision).toBe(github.revision);
    expect(directory.sourceCommit).toBe(github.sourceCommit);
    await expect(fs.stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    vi.unstubAllEnvs();
    await fs.rm(root, { recursive: true, force: true });
  }
});
