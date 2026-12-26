import type {
  HostText,
  Project,
  RecentProject,
  SuggestedRepository,
  WorkspaceUsage,
} from "@align/contracts";

import type { Bus, MockState } from "./state.js";
import { now } from "./state.js";
import { WORK_TYPES } from "./work-types.js";

/*
 * Opening repositories and what they cost on disk (32 §9), as the mock tells
 * it: two repositories were opened before this one, one directory is not a
 * git repository yet, and the worktree sizes are made up but stable.
 */

/** How many repositories the switcher remembers. */
const MAX_RECENTS = 10;

export interface MockProjects {
  recents: RecentProject[];
  /** Directories the mock treats as "not a git repository yet", for the init flow. */
  readonly plainDirs: Set<string>;
}

export function mockProjects(): MockProjects {
  return {
    recents: [
      { repoRoot: "/Users/me/align", name: "Align", lastOpenedAt: now(), addedAt: now() },
      {
        repoRoot: "/Users/me/work/storefront",
        name: "storefront",
        lastOpenedAt: new Date(Date.now() - 86_400_000).toISOString(),
        addedAt: new Date(Date.now() - 86_400_000).toISOString(),
      },
    ],
    plainDirs: new Set(["/Users/me/plain-folder"]),
  };
}

export function openProject(
  state: MockState,
  p: MockProjects,
  text: HostText,
  repoRoot: string,
  language: "zh" | "en" = "zh",
): Project {
  if (p.plainDirs.has(repoRoot)) throw new Error(text.errors.notGitRepo);
  const name = repoRoot.split("/").filter(Boolean).at(-1) ?? "project";
  const addedAt = p.recents.find((r) => r.repoRoot === repoRoot)?.addedAt ?? now();
  p.recents = [
    { repoRoot, name, lastOpenedAt: now(), addedAt },
    ...p.recents.filter((r) => r.repoRoot !== repoRoot),
  ].slice(0, MAX_RECENTS);
  state.project = {
    id: name,
    name,
    repoRoot,
    dataMode: "workflow",
    workTypes: WORK_TYPES,
    checks: ["pnpm test"],
    defaultProvider: "codex",
    coordinatorId: null,
    language,
  };
  state.files.set(
    ".work/project.yaml",
    `name: ${name}\nrepo: .\nchecks:\n  - pnpm test\nlanguage: ${language}\n`,
  );
  return state.project;
}

export function cloneRepository(url: string, into: string): string {
  const name = (url.replace(/\/+$/, "").split(/[/:]/).pop() ?? "repo").replace(/\.git$/, "");
  return `${into.replace(/\/+$/, "")}/${name}`;
}

export function workspaceUsage(state: MockState): WorkspaceUsage {
  const worktrees = [...state.workspaces.values()]
    .filter((w) => w.kind === "worktree")
    .map((w, i) => ({
      path: w.path,
      taskId: w.taskId,
      bytes: 18_000_000 + i * 7_500_000,
      dirty: w.dirty,
    }));
  return { worktrees, runs: { bytes: 42_000_000, runs: state.runs.size } };
}

/** Removes the checkouts whose task is done and which have nothing uncommitted. */
export function cleanWorkspaces(state: MockState, bus: Bus): { removed: string[] } {
  const removed: string[] = [];
  for (const w of [...state.workspaces.values()]) {
    if (w.dirty || w.kind !== "worktree") continue;
    if (state.tasks.get(w.taskId ?? "")?.status !== "done") continue;
    state.workspaces.delete(w.id);
    removed.push(w.path);
  }
  if (removed.length) bus.emit("workspaces");
  return { removed };
}

/** A small but real-looking shop codebase for the existing-repository guide path. */
export const STOREFRONT_FILES: Record<string, string> = {
  "README.md":
    "# storefront\n\nShop front, catalog, checkout and payments.\n\n```sh\npnpm install\npnpm dev\n```\n",
  "package.json":
    '{\n  "name": "storefront",\n  "private": true,\n  "scripts": { "dev": "pnpm -r dev", "test": "pnpm -r test" }\n}\n',
  "apps/web/src/App.tsx": "export function App() {\n  return <Shop />;\n}\n",
  "apps/web/src/pages/Search.tsx":
    "// TODO: pagination breaks below 400px\nexport function Search() {\n  return null;\n}\n",
  "packages/catalog/src/search.ts":
    "export function search(query: string) {\n  return query.trim();\n}\n",
  "packages/checkout/src/cart.ts":
    "export function addToCart(cart: string[], sku: string) {\n  return [...cart, sku];\n}\n",
  "services/payments/src/gateway.ts":
    '// Gateway v2; migration to v3 in progress\nexport const GATEWAY = "v2";\n',
  "docs/architecture.md": "# Architecture\n\nweb → catalog, checkout → payments.\n",
};

/** Repositories a local CLI has been used in that the person never opened here, newest first. */
export function suggestedRepositories(p: MockProjects, limit: number): SuggestedRepository[] {
  const known = new Set(p.recents.map((recent) => recent.repoRoot));
  const day = 86_400_000;
  return [
    {
      repoRoot: "/Users/me/side-project",
      name: "side-project",
      lastUsedAt: new Date(Date.now() - day).toISOString(),
      runtimes: ["claude"],
    },
    {
      repoRoot: "/Users/me/notes-app",
      name: "notes-app",
      lastUsedAt: new Date(Date.now() - 3 * day).toISOString(),
      runtimes: ["codex", "claude"],
    },
  ]
    .filter((repo) => !known.has(repo.repoRoot))
    .slice(0, limit);
}
