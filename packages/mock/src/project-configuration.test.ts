import { expect, test } from "vitest";
import { MockHost } from "./mock.js";

test.each(["work-default", "research"])(
  "%s configures only project navigation and preserves saved visibility and order",
  async (templateId) => {
    const host = new MockHost({ tickMs: 0 });
    try {
      const { repoRoot } = await host.openProject(`/Users/me/navigation-${templateId}`, {
        templateId,
      });
      const current = await host.projectConfiguration(repoRoot);
      expect(current.navigation.items.map((item) => item.id)).not.toContain("agents");
      const items = [...current.navigation.items].reverse().map((item) => ({
        id: item.id,
        visible: item.id !== "notes",
      }));
      const saved = await host.saveProjectNavigation(
        { expectedRevision: current.navigation.revision, items },
        repoRoot,
      );
      expect(saved.navigation.items.map(({ id, visible }) => ({ id, visible }))).toEqual(items);
      expect((await host.projectConfiguration(repoRoot)).navigation).toEqual(saved.navigation);
      await expect(
        host.saveProjectNavigation(
          { expectedRevision: current.navigation.revision, items: current.navigation.items },
          repoRoot,
        ),
      ).rejects.toThrow("PROJECT_NAVIGATION_CONFLICT");
    } finally {
      host.dispose();
    }
  },
);
