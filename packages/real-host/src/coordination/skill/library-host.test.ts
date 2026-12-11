import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { ada, git, makeBench, openHost, type Bench } from "../engine/host.fixture.js";
import { agentSkills } from "../engine/skills.js";
import { RealHost } from "../../platform/real-host.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

it.each(["local", "git"] as const)("materializes %s Skill pins", async (kind) => {
  const host = await openHost(bench);
  const source = join(bench.dir, "source");
  await mkdir(source, { recursive: true });
  await writeFile(
    join(source, "SKILL.md"),
    "---\nname: review\ndescription: Review changes\n---\nRead the diff.\n",
  );

  if (kind === "git") {
    git(source, "init", "-q");
    git(source, "add", ".");
    git(source, "commit", "-qm", "initial skill");
  }
  const added = await host.addSkill!(
    kind === "local" ? { kind, path: source } : { kind, url: `file://${source}` },
  );
  expect(added.created).toBe(true);
  expect((await host.skillLibrary!()).items[0]).toMatchObject({
    name: "review",
    status: "ready",
    files: ["SKILL.md"],
    boundAgentIds: [],
  });
  expect((await host.skillFile!({ name: "review", path: "SKILL.md" })).content).toContain(
    "Review changes",
  );

  const agent = await host.updateAgent!(ada.id, {
    skills: [`lib:review@${added.item.lock.sha}`],
  });
  expect(agent.skills).toEqual([`lib:review@${added.item.lock.sha}`]);
  expect((await host.skillLibrary!()).items[0]?.boundAgentIds).toEqual(["ada"]);
  const selection = {
    repoRoot: bench.repo,
    agent,
    level: "worker" as const,
    language: "en" as const,
    libraryDir: join(bench.stateDir, "skills"),
  };
  const skills = await agentSkills(selection);
  expect(skills.find((skill) => skill.description === "Review changes")?.content).toContain(
    "Read the diff.",
  );
  await writeFile(
    join(added.item.path, "SKILL.md"),
    "---\nname: review\ndescription: Tampered\n---\nchanged\n",
  );
  await expect(agentSkills(selection)).rejects.toThrow(/integrity/);
  await writeFile(join(added.item.path, "SKILL.md"), await readFile(join(source, "SKILL.md")));

  expect(await host.removeSkill!({ name: "review" })).toMatchObject({
    removed: false,
    boundAgentIds: ["ada"],
  });

  await writeFile(join(source, "SKILL.md"), "---\nname: review\ndescription: Updated\n---\nNew.\n");
  if (kind === "git") {
    git(source, "add", ".");
    git(source, "commit", "-qm", "updated skill");
  }
  const preview = await host.previewSkillUpdate!({ name: "review" });
  expect(preview.files.map((file) => file.path)).toEqual(["SKILL.md"]);
  await host.applySkillUpdate!({ name: "review", sha: preview.nextSha });
  expect((await host.skillFile!({ name: "review", path: "SKILL.md" })).content).toContain(
    "Updated",
  );
  const stale = (await host.skillCatalog({ expectedRepoRoot: bench.repo })).items.find(
    (item) => item.path === agent.skills![0],
  );
  expect(stale).toMatchObject({ status: "missing", aliases: [agent.skills![0]] });
  const history = (await host.skillLibrary!()).items[0]?.history ?? [];
  expect(history.some((revision) => revision.sha === added.item.lock.sha)).toBe(true);
  await host.rollbackSkill!({ name: "review", sha: added.item.lock.sha });
  expect((await host.skillFile!({ name: "review", path: "SKILL.md" })).content).toContain(
    "Review changes",
  );

  await host.updateAgent!(ada.id, { skills: [] });
  expect(await host.removeSkill!({ name: "review" })).toMatchObject({ removed: true });
  await expect(readFile(join(bench.stateDir, "skills.lock.json"), "utf8")).resolves.toContain(
    '"skills": {}',
  );
});

it("protects library bindings in another registered project", async () => {
  const host = await openHost(bench);
  const source = join(bench.dir, "shared");
  await mkdir(source);
  await writeFile(join(source, "SKILL.md"), "---\nname: shared\ndescription: Shared\n---\nbody\n");
  const added = await host.addSkill!({ kind: "local", path: source });
  await host.updateAgent!(ada.id, { skills: [`lib:shared@${added.item.lock.sha}`] }, bench.repo);
  const other = join(bench.dir, "other");
  git(bench.dir, "clone", "-q", bench.repo, other);
  await host.close();
  const reopened = new RealHost({ stateDir: bench.stateDir });
  bench.hosts.push(reopened);
  await reopened.openProject(other);
  expect(await reopened.removeSkill!({ name: "shared" })).toMatchObject({
    removed: false,
    boundAgentIds: [ada.id],
  });
  await reopened.openProject(bench.repo);
  await reopened.updateAgent!(ada.id, { skills: [] }, bench.repo);
  await reopened.openProject(other);
  expect((await reopened.removeSkill!({ name: "shared" })).removed).toBe(true);
});

it("refuses to remove a project MCP server while a member still binds it", async () => {
  const host = await openHost(bench);
  const server = await host.saveMcpServer(
    {
      name: "reader",
      definition: { transport: "stdio", command: process.execPath, args: [], env: {} },
      enabled: true,
    },
    bench.repo,
  );
  await host.updateAgent!(
    ada.id,
    {
      mcp: {
        bindings: [{ serverId: server.id, enabled: true }],
        managed: [],
        native: { inherit: true, excluded: [] },
      },
    },
    bench.repo,
  );
  await expect(host.removeMcpServer(server.id, bench.repo, server.revision)).rejects.toThrow(
    ada.name,
  );
  expect((await host.mcpServers()).map((server) => server.name)).toEqual(["reader"]);
  await host.updateAgent!(
    ada.id,
    { mcp: { bindings: [], managed: [], native: { inherit: true, excluded: [] } } },
    bench.repo,
  );
  await host.removeMcpServer(server.id, bench.repo, server.revision);
  expect(await host.mcpServers()).toEqual([]);
});

it("protects a closed project's Skill binding after ten newer projects and Host restart", async () => {
  const host = await openHost(bench);
  const added = await host.addSkill!({
    kind: "manual",
    files: [
      {
        op: "put",
        path: "SKILL.md",
        content: "---\nname: shared\ndescription: Shared\n---\nbody\n",
      },
    ],
  });
  await host.updateAgent!(
    ada.id,
    { skills: [`lib:shared@${added.item.lock.revision}`] },
    bench.repo,
  );
  await host.close();
  const otherHost = new RealHost({ stateDir: bench.stateDir });
  bench.hosts.push(otherHost);
  let last = "";
  for (let n = 0; n < 10; n++) {
    last = join(bench.dir, `newer-${n}`);
    git(bench.dir, "clone", "-q", bench.repo, last);
    await otherHost.openProject(last);
  }
  expect((await otherHost.recentProjects()).map((item) => item.repoRoot)).not.toContain(bench.repo);
  await otherHost.close();
  const restarted = new RealHost({ stateDir: bench.stateDir });
  bench.hosts.push(restarted);
  await restarted.openProject(last);
  expect(await restarted.removeSkill!({ name: "shared" })).toMatchObject({
    removed: false,
    boundAgentIds: [ada.id],
  });
  expect((await restarted.skillLibrary!()).items[0]?.name).toBe("shared");
  await rename(bench.repo, `${bench.repo}.away`);
  await expect(restarted.removeSkill!({ name: "shared" })).rejects.toThrow(
    /Cannot confirm Skill bindings/,
  );
  await rename(`${bench.repo}.away`, bench.repo);
  await restarted.openProject(bench.repo);
  await restarted.updateAgent!(ada.id, { skills: [] }, bench.repo);
  await restarted.openProject(last);
  expect((await restarted.removeSkill!({ name: "shared" })).removed).toBe(true);
});

it("keeps an ambiguous commit pin visible as missing while offering its exact content revision", async () => {
  const host = await openHost(bench),
    source = join(bench.dir, "source");
  for (const subdir of ["a", "b"]) {
    await mkdir(join(source, subdir), { recursive: true });
    await writeFile(
      join(source, subdir, "SKILL.md"),
      `---\nname: review\ndescription: Review\n---\n${subdir}\n`,
    );
  }
  git(source, "init", "-q");
  git(source, "add", ".");
  git(source, "commit", "-qm", "two skills");
  const first = await host.addSkill!({ kind: "git", url: `file://${source}`, subdir: "a" });
  const pin = `lib:review@${first.item.lock.sha}`;
  await host.updateAgent!(ada.id, { skills: [pin] });
  const preview = await host.previewSkillUpdate!({
    name: "review",
    source: { kind: "git", url: `file://${source}`, subdir: "b" },
  });
  const second = await host.applySkillUpdate!({
    name: "review",
    sha: preview.nextRevision!,
    previewId: preview.previewId!,
  });
  const catalog = await host.skillCatalog({ expectedRepoRoot: bench.repo });
  expect(catalog.items.find((item) => item.path === pin)).toMatchObject({
    status: "missing",
    aliases: [pin],
  });
  expect(
    catalog.items.find((item) => item.path === `lib:review@${second.item.lock.revision}`),
  ).toMatchObject({ status: "ready", aliases: [`lib:review@${second.item.lock.revision}`] });
});
