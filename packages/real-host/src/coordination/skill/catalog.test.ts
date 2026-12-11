import { selectedSkillDirs } from "./catalog.js";
import { mkdir, readFile, realpath, writeFile, symlink, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { makeBench, openHost, ada, waitFor, type Bench } from "../engine/host.fixture.js";
import { agentSkills } from "../engine/skills.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());
const body = (name: string) =>
  `---\nname: ${name}\ndescription: Review ${name}\n---\nUse ${name} reference.\n`;
async function put(path: string, content: string) {
  await mkdir(path, { recursive: true });
  await writeFile(join(path, "SKILL.md"), content);
}

it("scans explicit roots, merges aliases, diagnoses metadata/conflicts and saves the same Agent selection across reopen", async () => {
  const host = await openHost(bench);
  const root = join(bench.repo, ".agents/skills");
  await put(join(root, "review"), body("review"));
  await symlink(join(root, "review"), join(root, "alias"));
  await put(join(root, "missing-meta"), "just text");
  await put(join(root, "missing-description"), "---\nname: incomplete\n---\n");
  await put(join(root, "broken"), "---\nname: [broken\n---\n");
  await mkdir(join(root, "missing-file"));
  const outside = join(bench.dir, "outside");
  await put(outside, body("outside"));
  await symlink(outside, join(root, "escape"));
  const catalog = await host.skillCatalog({ expectedRepoRoot: bench.repo });
  expect(catalog.items.filter((item) => item.name === "review")).toHaveLength(1);
  expect(catalog.items.filter((item) => item.status === "invalid")).toHaveLength(5);
  await host.saveAgent({ ...ada, skills: [".agents/skills/review"] });
  await host.close(0);
  const reopened = await openHost(bench, []);
  expect((await reopened.agents())[0]?.skills).toEqual([".agents/skills/review"]);
  const before = await readFile(join(bench.repo, ".work/agents.yaml"), "utf8");
  await put(join(root, "duplicate"), body("review"));
  await expect(reopened.saveAgent({ ...ada, skills: [".agents/skills/review"] })).rejects.toThrow(
    /conflict/,
  );
  expect(await readFile(join(bench.repo, ".work/agents.yaml"), "utf8")).toBe(before);
  await rm(join(root, "duplicate"), { recursive: true });
  await rm(join(root, "review/SKILL.md"));
  const run = await reopened.say({ agentId: "ada" }, "Read selected skill");
  await waitFor(() =>
    reopened.runs().then((runs) => runs.find((item) => item.id === run.id)?.outcome === "failed"),
  );
  expect((await reopened.runs()).find((item) => item.id === run.id)?.summary).toContain("SKILL.md");
});

it("hands every selected Skill to the turn inline, beside the product Skill, without writing anything", async () => {
  const a = join(bench.repo, ".agents/skills/a"),
    b = join(bench.repo, ".agents/skills/b");
  await put(a, body("a"));
  await put(b, body("b"));
  await writeFile(join(b, "reference.md"), "extra\n");
  const skills = await agentSkills({
    repoRoot: bench.repo,
    agent: {
      ...ada,
      effort: "",
      archived: false,
      skills: [".agents/skills/a", ".agents/skills/b"],
    },
    language: "en",
  });
  const byName = new Map(skills.map((skill) => [skill.name, skill]));
  expect(byName.get("a")?.content).toBe(body("a"));
  expect(byName.get("b")?.files).toEqual([{ path: "reference.md", content: "extra\n" }]);
  expect(byName.get("align")?.files[0]?.content).toContain("align task done");
  expect(existsSync(join(bench.repo, "AGENTS.md"))).toBe(false);
});

it("refuses source and destination symlink escapes without writing outside the workspace", async () => {
  const external = join(bench.dir, "external");
  await mkdir(external);
  await put(join(external, "review"), body("review"));
  await symlink(external, join(bench.repo, "configured"));
  await expect(selectedSkillDirs(bench.repo, ["review"], "configured")).rejects.toThrow(
    "Skill root leaves repository",
  );
  expect(await selectedSkillDirs(bench.repo, ["review"], external)).toEqual([
    await realpath(join(external, "review")),
  ]);
});
