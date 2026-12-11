// Native Skill discovery: the skills a CLI finds by itself, as Multica's daemon
// lists them (local-skills request), with Align's Skill Library tree snapshotter
// (`skill-tree.ts`) preserving executable modes and binary assets.
import { createHash, randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { NativeSkillRef, RuntimeSkills, RuntimeSkillsInput } from "@align/contracts";
import { parse, stringify } from "yaml";
import { keyOfRuntime } from "../../runtime/catalog.js";
import type { InventorySource } from "../mcp/native.js";
import { editSkillTree } from "./edits.js";
import { insideSkill, skillTree } from "./skill-tree.js";
import type { CapturedSkill, SkillLibrarySource } from "./sources.js";

interface Inventory {
  at: number;
  result: RuntimeSkills;
  paths: Map<string, { path: string; rootPath: string; revision: string; rootKind: string }>;
}

/** The daemon reports paths under the home directory as `~/…`. */
const expandHome = (path: string) =>
  path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path;

export class NativeSkills {
  readonly #inventories = new Map<string, Inventory>();
  constructor(
    private readonly repoRoot: string,
    private readonly source: InventorySource,
  ) {}

  async discover(input: RuntimeSkillsInput): Promise<RuntimeSkills> {
    if (input.expectedRepoRoot !== this.repoRoot) throw new Error("Project changed");
    const discovered = await this.source.inventory(keyOfRuntime(input.runtimeId)).catch(() => null);
    const inventoryId = randomUUID();
    // Same CLI, same skill list: the scope is what the daemon reported.
    const scopeId = discovered
      ? createHash("sha256")
          .update(JSON.stringify(discovered.skills.map((skill) => [skill.root, skill.source_path])))
          .digest("hex")
          .slice(0, 16)
      : "unavailable";
    const paths: Inventory["paths"] = new Map();
    const items: RuntimeSkills["items"][number][] = [];
    const warnings: string[] = [];
    const seen = new Set<string>();

    if (discovered?.supported) {
      for (const entry of discovered.skills) {
        if (paths.size >= 256) break;
        let canonical: string;
        try {
          canonical = await realpath(expandHome(entry.source_path));
        } catch {
          continue;
        }
        if (seen.has(canonical)) continue;
        seen.add(canonical);
        const rootKind: NativeSkillRef["root"] =
          entry.root === "plugin" || entry.root === "universal" || entry.root === "project"
            ? entry.root
            : "provider";
        let tree;
        try {
          tree = await skillTree(canonical);
        } catch {
          tree = null;
        }
        const ref: NativeSkillRef = {
          runtimeId: input.runtimeId,
          scopeId,
          root: rootKind,
          key: entry.key,
          name: tree?.name ?? entry.name,
          ...(entry.plugin ? { plugin: entry.plugin } : {}),
        };
        const id = createHash("sha256").update(JSON.stringify(ref)).digest("hex");
        const canDisable =
          Boolean(entry.can_disable) &&
          /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(ref.name) &&
          rootKind !== "plugin";
        const revision = tree?.revision ?? createHash("sha256").update(canonical).digest("hex");
        items.push({
          id,
          ref,
          name: ref.name,
          description: tree?.description ?? entry.description ?? "",
          path: canonical,
          revision,
          fileCount: tree?.files.size ?? entry.file_count,
          canDisable,
          ...(!canDisable
            ? { reason: "This runtime has no verified per-Skill suppression for this source" }
            : {}),
        });
        paths.set(id, { path: canonical, rootPath: canonical, revision, rootKind });
      }
    } else if (!discovered) {
      warnings.push("Native Skill discovery is unavailable");
    }

    if (input.runtimeId === "claude") {
      for (let index = 0; index < items.length; index++) {
        const item = items[index]!;
        if (
          item.canDisable &&
          items.filter((other) => other.name === item.name && other.ref.root !== "plugin").length >
            1
        ) {
          items[index] = {
            ...item,
            canDisable: false,
            reason:
              "Multiple native Skills share this invocation name; per-source suppression cannot be verified",
          };
        }
      }
    }

    const result: RuntimeSkills = {
      inventoryId,
      runtimeId: input.runtimeId,
      scopeId,
      capturedAt: new Date().toISOString(),
      status: !discovered?.supported ? "unsupported" : warnings.length ? "partial" : "ready",
      warnings: [...new Set(warnings)],
      items: items.sort((a, b) => a.name.localeCompare(b.name)),
    };

    for (const [id, entry] of this.#inventories)
      if (Date.now() - entry.at > 15 * 60000 || this.#inventories.size >= 32)
        this.#inventories.delete(id);
    this.#inventories.set(inventoryId, { at: Date.now(), result, paths });
    return result;
  }

  async capture(source: SkillLibrarySource): Promise<CapturedSkill> {
    if (source.expectedRepoRoot !== this.repoRoot) throw new Error("Project changed");
    const inventory = this.#inventories.get(source.inventoryId ?? ""),
      selected = inventory?.paths.get(source.itemId ?? "");
    if (
      !inventory ||
      !selected ||
      Date.now() - inventory.at > 15 * 60000 ||
      source.runtimeId !== inventory.result.runtimeId
    )
      throw new Error("Refresh native Skill discovery before copying");
    const canonical = await realpath(selected.path);
    if (!insideSkill(selected.rootPath, canonical))
      throw new Error("Native Skill source moved outside its root");
    let tree = await skillTree(canonical);
    if (tree.revision !== selected.revision)
      throw new Error("Native Skill changed; refresh before copying");
    if (source.name && source.name !== tree.name) {
      const body = tree.files.get("SKILL.md")!.toString("utf8"),
        header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(body)!;
      const metadata = parse(header[1]!) as Record<string, unknown>;
      metadata.name = source.name;
      tree = editSkillTree(tree, [
        {
          op: "put",
          path: "SKILL.md",
          content: `---\n${stringify(metadata)}---\n${body.slice(header[0].length)}`,
        },
      ]);
    }
    return tree;
  }

  origin(source: SkillLibrarySource): SkillLibrarySource {
    const inventory = this.#inventories.get(source.inventoryId ?? ""),
      selected = inventory?.paths.get(source.itemId ?? "");
    if (!inventory || !selected) throw new Error("Native Skill inventory is unavailable");
    return { ...source, sourcePath: selected.path, scopeId: inventory.result.scopeId };
  }
}
