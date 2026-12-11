import { expect, it } from "vitest";
import { MockHost } from "./mock.js";

it("keeps reviewed library revisions and pinned catalog selections", async () => {
  const host = new MockHost({ tickMs: 0, seeded: false });
  try {
    const root = (await host.openProject("/skill-library")).repoRoot;
    const body = "---\nname: review\ndescription: Review\n---\nfirst\n";
    host.state.files.set("/source/SKILL.md", body);
    const source = { kind: "local" as const, path: "/source" };
    const first = await host.addSkill(source);
    expect((await host.addSkill(source)).created).toBe(false);
    host.state.files.set("/source/SKILL.md", body.replace("first", "second"));
    await expect(host.addSkill(source)).rejects.toThrow(/preview and apply/);
    const preview = await host.previewSkillUpdate({ name: "review" });
    await host.applySkillUpdate({ name: "review", sha: preview.nextSha });
    const pin = `lib:review@${first.item.lock.sha}`;
    expect(
      (await host.skillCatalog({ expectedRepoRoot: root, selected: [pin] })).items.find(
        (item) => item.path === pin,
      )?.status,
    ).toBe("missing");
    expect((await host.skillFile({ name: "review", path: "SKILL.md" })).content).toContain(
      "second",
    );
    await host.rollbackSkill({ name: "review", sha: first.item.lock.sha });
    expect((await host.skillFile({ name: "review", path: "SKILL.md" })).content).toBe(body);
  } finally {
    host.dispose();
  }
});
