import {
  canonicalWorkBodyPath,
  contentKey,
  contentRevision,
  projectNoteTitle,
  projectMaterialBody,
  validContentRef,
  type AdoptContentInput,
  type ContentAdoption,
  type ContentRef,
  type ContentVersion,
} from "@align/contracts";
import { ImmutableFiles } from "./immutable-files.js";
import type { ProjectContentFiles } from "./project-content.js";
import type { WorkflowFiles } from "./workflow.js";

const digest = /^[a-f0-9]{64}$/;
const versionPath = (revision: string) => {
  if (!digest.test(revision)) throw new Error("Invalid content revision");
  return `.work/versions/${revision}.json`;
};

/** Resolve through the original owner. Captures are immutable history, never another editable body. */
export class ContentVersions {
  private records: ImmutableFiles;
  constructor(
    root: string,
    private work: WorkflowFiles,
    private content: ProjectContentFiles,
  ) {
    this.records = new ImmutableFiles(root);
  }

  async read(ref: ContentRef, revision?: string): Promise<ContentVersion> {
    if (!validContentRef(ref)) throw new Error("Invalid content reference");
    if (revision !== undefined) {
      const saved = await this.records.read(versionPath(revision));
      if (saved === null) throw new Error("Content version is unavailable");
      return this.decode(saved, ref, revision);
    }
    let value: Omit<ContentVersion, "revision">;
    if (ref.kind === "decision") {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(ref.id))
        throw new Error("Invalid decision identity");
      const path = `.work/decisions/${ref.id}.md`;
      const body = await this.content.read(path);
      if (body === null) throw new Error("Decision source is unavailable");
      value = { ref, title: projectNoteTitle(body), format: "markdown", body, path };
    } else if (ref.kind === "note") {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(ref.id))
        throw new Error("Invalid note identity");
      const path = `.work/notes/${ref.id}.md`;
      const body = await this.content.read(path);
      if (body === null) throw new Error("Source note is unavailable");
      value = { ref, title: projectNoteTitle(body), format: "markdown", body, path };
    } else if (ref.kind === "canvas") {
      const raw = await this.content.read(".work/space.json");
      const scene = raw ? JSON.parse(raw) : null;
      const card = scene?.nodes?.find((n: { id: string }) => n.id === ref.id);
      if (card?.data?.kind !== "text" || typeof card.data.text !== "string")
        throw new Error("Canvas text source is unavailable");
      value = {
        ref,
        title: projectNoteTitle(card.data.text),
        format: "markdown",
        body: card.data.text,
      };
    } else if (ref.kind === "asset") {
      const path = ref.id.startsWith(".work/assets/")
        ? ref.id
        : await this.work.contextAssetPath(ref.id);
      const body = path.startsWith(".work/assets/")
        ? await this.content.readImage(path)
        : await this.work.readContextAsset(path);
      value = { ref, title: path.split("/").at(-1)!, format: "image", body, path };
    } else if (ref.kind === "context") {
      const resource = (await this.work.contextResources()).find((r) => r.id === ref.id);
      if (!resource || resource.kind === "feedback")
        throw new Error("Source document is unavailable");
      const body = await this.work.readFile(resource.path);
      value = {
        ref,
        title: resource.title,
        body,
        format: /\.md$/i.test(resource.path) ? "markdown" : "text",
        path: resource.path,
      };
    } else {
      const node = await this.work.contentWork(ref.id);
      const path = canonicalWorkBodyPath(node, await this.work.contextResources());
      const body = path ? await this.work.readFile(path) : node.body;
      value = {
        ref,
        title: node.title,
        format: "markdown",
        body: node.acceptance ? `${body}\n\n## 验收\n\n${node.acceptance}` : body,
        ...(path ? { path } : {}),
      };
    }
    return { ...value, revision: await contentRevision(value) };
  }

  async capture(ref: ContentRef, revision: string): Promise<ContentVersion> {
    const current = await this.read(ref);
    if (current.revision !== revision) throw new Error("CONTENT_VERSION_CHANGED");
    return this.preserve(current);
  }

  /** Enumerate the one immutable store; every record is verified before refs are filtered. */
  async list(ref: ContentRef): Promise<readonly ContentVersion[]> {
    if (!validContentRef(ref)) throw new Error("Invalid content reference");
    const versions: ContentVersion[] = [];
    for (const name of [...(await this.records.list(".work/versions"))].sort()) {
      const match = /^([a-f0-9]{64})\.json$/.exec(name);
      if (!match) continue;
      const revision = match[1]!;
      const raw = await this.records.read(versionPath(revision));
      if (raw === null) throw new Error("Content version disappeared while listing history");
      const version = await this.decodeStored(raw, revision);
      if (contentKey(version.ref) === contentKey(ref)) versions.push(version);
    }
    return versions;
  }

  /** Internal publication path: a server-verified generated body is archived before its note can be edited. */
  async preserve(version: ContentVersion): Promise<ContentVersion> {
    await this.decode(JSON.stringify(version), version.ref, version.revision);
    const saved = await this.records.create(versionPath(version.revision), JSON.stringify(version));
    return this.decode(saved, version.ref, version.revision);
  }

  async adopt(input: AdoptContentInput): Promise<ContentAdoption> {
    const version = await this.read(input.ref, input.revision);
    return this.work.adoptContent({ ...input, title: version.title });
  }
  async adoptedContext(workIds: readonly string[]) {
    const selected = new Map<string, ContentAdoption>();
    for (const workId of workIds)
      for (const adoption of (await this.work.workMaterials(workId)).adoptions)
        selected.set(contentKey(adoption.ref), adoption);
    return Promise.all(
      [...selected.values()].map(async (adoption) => {
        const version = await this.read(adoption.ref, adoption.revision);
        if (version.format === "image")
          throw new Error("Pinned image input needs an image-capable conversation runtime");
        return {
          path: `${version.path ?? contentKey(version.ref)} @ ${version.revision}`,
          content: projectMaterialBody(version.body),
          replacePath: version.path,
        };
      }),
    );
  }

  private async decode(raw: string, ref: ContentRef, revision: string): Promise<ContentVersion> {
    const version = await this.decodeStored(raw, revision);
    if (contentKey(version.ref) !== contentKey(ref))
      throw new Error("Content version failed integrity verification");
    return version;
  }

  private async decodeStored(raw: string, revision: string): Promise<ContentVersion> {
    const version: ContentVersion = JSON.parse(raw);
    if (
      !validContentRef(version.ref) ||
      version.revision !== revision ||
      typeof version.title !== "string" ||
      typeof version.body !== "string" ||
      !["markdown", "text", "image"].includes(version.format) ||
      !validVersionPath(version.path) ||
      (await contentRevision(version)) !== revision
    )
      throw new Error("Content version failed integrity verification");
    return version;
  }
}

function validVersionPath(path: string | undefined): boolean {
  if (path === undefined) return true;
  if (!path || path.startsWith("/") || path.includes("\\")) return false;
  return path.split("/").every((part) => part && part !== "." && part !== "..");
}
