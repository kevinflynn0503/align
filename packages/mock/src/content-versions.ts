import {
  canonicalWorkBodyPath,
  contentKey,
  contentRevision,
  projectNoteTitle,
  type AdoptContentInput,
  type ContentAdoption,
  type ContentRef,
  type ContentVersion,
  type Host,
  type WorkMaterials,
} from "@align/contracts";
import type { MockState } from "./state.js";

/** Deterministic project-scoped version history behind the same UI contract as the file Host. */
export class MockContentVersions {
  private versions = new Map<string, ContentVersion>();
  private adoptions = new Map<string, ContentAdoption[]>();
  constructor(
    private state: MockState,
    private host: Host,
    private changed: () => void,
  ) {}
  private scope(root: string) {
    if (!root || root !== this.state.project?.repoRoot)
      throw new Error("The content belongs to a different project");
    return `${root}\0`;
  }
  read = async (ref: ContentRef, root: string, revision?: string): Promise<ContentVersion> => {
    const scope = this.scope(root);
    if (revision !== undefined) {
      const saved = this.versions.get(scope + revision);
      if (!saved || contentKey(saved.ref) !== contentKey(ref))
        throw new Error("Content version is unavailable");
      return structuredClone(saved);
    }
    const resources = await this.host.contextResources();
    let value: Omit<ContentVersion, "revision">;
    if (ref.kind === "decision") {
      const path = `.work/decisions/${ref.id}.md`;
      const body = await this.host.readProjectContent!(path, root);
      if (body === null) throw new Error("Decision source is unavailable");
      value = { ref, title: projectNoteTitle(body), format: "markdown", body, path };
    } else if (ref.kind === "note") {
      const path = `.work/notes/${ref.id}.md`;
      const body = await this.host.readProjectContent!(path, root);
      if (body === null) throw new Error("Source note is unavailable");
      value = { ref, title: projectNoteTitle(body), format: "markdown", body, path };
    } else if (ref.kind === "context") {
      const resource = resources.find((r) => r.id === ref.id);
      if (!resource) throw new Error("Source document is unavailable");
      value = {
        ref,
        title: resource.title,
        format: /\.md$/i.test(resource.path) ? "markdown" : "text",
        body: await this.host.readFile(resource.path),
        path: resource.path,
      };
    } else if (ref.kind === "canvas") {
      const raw = await this.host.readProjectContent!(".work/space.json", root);
      const card = raw
        ? JSON.parse(raw).nodes?.find((n: { id: string }) => n.id === ref.id)
        : undefined;
      if (card?.data?.kind !== "text") throw new Error("Canvas text source is unavailable");
      value = {
        ref,
        title: projectNoteTitle(card.data.text),
        format: "markdown",
        body: card.data.text,
      };
    } else if (ref.kind === "asset") {
      const body = ref.id.startsWith(".work/assets/")
        ? await this.host.readProjectImage!(ref.id, root)
        : await this.host.readContextAsset(ref.id);
      value = { ref, title: ref.id.split("/").at(-1)!, format: "image", body, path: ref.id };
    } else {
      const node = this.state.tasks.get(ref.id) ?? this.state.areas.get(ref.id);
      if (!node) throw new Error("Source work is unavailable");
      const path = "docs" in node ? canonicalWorkBodyPath(node, resources) : undefined;
      const body = path
        ? await this.host.readFile(path)
        : "summary" in node
          ? node.summary
          : (node.goal ?? "");
      value = {
        ref,
        title: node.title,
        format: "markdown",
        body: node.acceptance ? `${body}\n\n## 验收\n\n${node.acceptance}` : body,
        ...(path ? { path } : {}),
      };
    }
    return { ...value, revision: await contentRevision(value) };
  };
  capture = async (ref: ContentRef, revision: string, root: string) => {
    const current = await this.read(ref, root);
    if (current.revision !== revision) throw new Error("CONTENT_VERSION_CHANGED");
    this.versions.set(this.scope(root) + revision, structuredClone(current));
    return current;
  };
  list = async (ref: ContentRef, root: string): Promise<readonly ContentVersion[]> => {
    const scope = this.scope(root);
    return [...this.versions.entries()]
      .filter(
        ([key, version]) => key.startsWith(scope) && contentKey(version.ref) === contentKey(ref),
      )
      .map(([, version]) => structuredClone(version))
      .sort((a, b) => a.revision.localeCompare(b.revision));
  };
  preserve = async (version: ContentVersion, root: string) => {
    if ((await contentRevision(version)) !== version.revision)
      throw new Error("Invalid generated version");
    this.versions.set(this.scope(root) + version.revision, structuredClone(version));
    return version;
  };
  materials = async (id: string, root: string): Promise<WorkMaterials> => {
    const key = this.scope(root) + id;
    const node = this.state.tasks.get(id) ?? this.state.areas.get(id);
    if (!node) throw new Error("Work is unavailable");
    const adoptions = this.adoptions.get(key) ?? [];
    const resources = await this.host.contextResources();
    const refs: ContentRef[] = resources
      .filter(
        (r) =>
          r.kind !== "feedback" &&
          (r.ownerId === id || ("docs" in node && node.docs.includes(r.path))),
      )
      .map((r) => ({ kind: "context", id: r.id }));
    refs.push(...adoptions.map((a) => a.ref));
    return {
      workId: id,
      revision: JSON.stringify({ node, adoptions }),
      refs: [...new Map(refs.map((r) => [contentKey(r), r])).values()],
      adoptions: structuredClone(adoptions),
    };
  };
  adopt = async (input: AdoptContentInput, root: string): Promise<ContentAdoption> => {
    const key = this.scope(root) + input.workId;
    const current = await this.materials(input.workId, root);
    const old = current.adoptions.find((a) => a.id === input.requestId);
    if (old) {
      if (old.revision !== input.revision || contentKey(old.ref) !== contentKey(input.ref))
        throw new Error("ADOPTION_REQUEST_CONFLICT");
      return old;
    }
    if (current.revision !== input.expectedWorkRevision) throw new Error("WORK_CONTENT_CONFLICT");
    const version = await this.read(input.ref, root, input.revision);
    const result = {
      id: input.requestId,
      ref: input.ref,
      revision: input.revision,
      title: version.title,
      adoptedAt: new Date().toISOString(),
    };
    this.scope(root);
    this.adoptions.set(key, [...current.adoptions, result]);
    this.changed();
    return result;
  };
}
