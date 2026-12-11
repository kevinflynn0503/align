import { expect, it } from "vitest";
import { busyBranches, busyCommits, busyGitHistory } from "../../../dev/git-graph-fixture.js";
import type { CodeBranch, CodeCommit } from "../../store.js";
import { buildCommitGraph } from "./graph-layout.js";

const commit = (hash: string, parents: string[] = []): CodeCommit => ({
  hash,
  parents,
  subject: hash,
  author: "Test",
  at: "2026-09-10T00:00:00Z",
});
const branch = (name: string, hash: string, current = false): CodeBranch => ({
  name,
  hash,
  current,
  ref: `refs/heads/${name}`,
  remote: false,
});

/** Walk each actual child→parent connection through consecutive row tracks.
 * It must reach that parent's node, or the matching visible boundary. */
function expectConnected(commits: CodeCommit[], graph: ReturnType<typeof buildCommitGraph>) {
  expect(graph.rows.map((row) => row.hash)).toEqual(commits.map((item) => item.hash));
  commits.forEach((child, start) =>
    child.parents.forEach((parent) => {
      const edge = graph.rows[start]!.segments.find(
        (segment) => segment.origin === child.hash && segment.target === parent,
      )!;
      expect(edge).toBeDefined();
      expect(edge.from).toBe(graph.rows[start]!.lane);
      let lane = edge.to;
      const parentRow = graph.rows.findIndex((row) => row.hash === parent);
      const end = parentRow < 0 ? graph.rows.length : parentRow;
      for (let index = start + 1; index < end; index++) {
        const next = graph.rows[index]!.segments.find(
          (segment) =>
            segment.origin === null && segment.target === parent && segment.from === lane,
        )!;
        expect(next).toBeDefined();
        lane = next.to;
      }
      if (parentRow < 0)
        expect(graph.boundary).toContainEqual(expect.objectContaining({ hash: parent, lane }));
      else expect(lane).toBe(graph.rows[parentRow]!.lane);
    }),
  );
}

it("keeps both merge parents continuous while the main first-parent track stays primary", () => {
  const commits = [
    commit("merge", ["main", "side"]),
    commit("main", ["base"]),
    commit("side", ["base"]),
    commit("base"),
  ];
  const graph = buildCommitGraph(commits, [branch("main", "merge", true)]);
  expectConnected(commits, graph);
  expect(graph.columns).toBe(2);
  expect(graph.rows.filter((row) => row.primary).map((row) => row.hash)).toEqual([
    "merge",
    "main",
    "base",
  ]);
  expect(graph.boundary).toEqual([]);
});

it("reuses a released side track across successive forks rather than reserving one per branch", () => {
  const commits = [
    ...Array.from({ length: 35 }, (_, index) => commit(`tip-${index}`, ["base"])),
    commit("base"),
  ];
  const refs = commits.slice(0, -1).map((item) => branch(item.hash, item.hash));
  const graph = buildCommitGraph(commits, refs);
  expectConnected(commits, graph);
  expect(graph.columns).toBe(2);
  expect(new Set(graph.rows.slice(1, -1).map((row) => row.lane)).size).toBe(1);
  const aliases = [
    ...refs,
    ...refs.map((ref) => ({
      ...ref,
      name: `origin/${ref.name}`,
      ref: `refs/remotes/origin/${ref.name}`,
      remote: true,
    })),
  ];
  expect(buildCommitGraph(commits, aliases).rows).toEqual(graph.rows);
});

it("marks a truncated parent after 200 commits without losing or duplicating a connection", () => {
  const commits = Array.from({ length: 200 }, (_, index) => commit(`c${index}`, [`c${index + 1}`]));
  const graph = buildCommitGraph(commits, [branch("main", "c0", true)]);
  expectConnected(commits, graph);
  expect(graph.columns).toBe(1);
  expect(graph.boundary).toEqual([{ hash: "c200", lane: 0, primary: true }]);
  expect(graph.rows.every((row) => row.primary)).toBe(true);
});

it("joins multiple parents and frees all tracks before an unrelated root", () => {
  const commits = [
    commit("merge", ["a", "b", "c"]),
    commit("a", ["base"]),
    commit("b", ["base"]),
    commit("c", ["base"]),
    commit("base"),
    commit("other"),
  ];
  const graph = buildCommitGraph(commits, []);
  expectConnected(commits, graph);
  expect(graph.columns).toBe(3);
  expect(graph.rows.at(-1)?.lane).toBe(0);
  expect(graph.boundary).toEqual([]);
});

it("keeps every parent reachable through busy all-ref and selected-branch histories", async () => {
  const selected = await busyGitHistory.gitCommits(200, busyBranches[0]!.hash);
  expect(selected.length).toBeLessThan(busyCommits.length);
  for (const commits of [busyCommits, [...selected]]) {
    const graph = buildCommitGraph(commits, busyBranches);
    expectConnected(commits, graph);
    expect(graph.columns).toBe(3);
    expect(graph.boundary).toHaveLength(1);
  }
});
