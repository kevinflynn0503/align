import { readFileSync } from "node:fs";

import type { WorkTypeDefinition } from "@align/contracts";
import { parseWorkDefinitionTypes, workDefinitionDocument } from "@align/contracts";
import { expect, it } from "vitest";

import { MockHost } from "./mock.js";
import {
  type MockTemplateId,
  mockTemplates,
  researchTypes,
  templateCollections,
  templateViews,
} from "./project-templates.js";
import { WORK_TYPES } from "./work-types.js";

/*
 * The mock declares the two scenarios it offers in TypeScript because it runs in
 * a browser and cannot read the template files itself. That makes it a
 * copy of `resources/templates/<id>/definition.yaml`, and a copy drifts silently: nothing
 * type-checks a Chinese word against a YAML file. This is the comparison, run
 * the only place both sides are reachable — the mock may import
 * `@align/contracts` (the one parser), and a test may read the templates off disk.
 */

const document = (id: string) =>
  workDefinitionDocument(
    readFileSync(
      new URL(`../../../resources/templates/${id}/definition.yaml`, import.meta.url),
      "utf8",
    ),
  );

const template = (id: string): WorkTypeDefinition[] => parseWorkDefinitionTypes(document(id));

/*
 * The one accepted difference: the demo's board columns. `task` is the type the
 * board renders, and the mock has always labelled those three states with the
 * column words a person sees there (待派发 / 等你处理 / 待审查) rather than the
 * template's own. Six acceptance tests read those words, so neither side is
 * renamed here — the difference is named, and every OTHER difference fails.
 * The mock reuses one `task` object for both scenarios, so it is allowed in both.
 */
const BOARD_COLUMN_WORDS: Readonly<Record<string, readonly string[]>> = {
  task: ["ready", "blocked", "review"],
};

const shape = (type: WorkTypeDefinition) => ({
  id: type.id,
  label: type.label,
  role: type.role,
  states: [...type.states],
  children: [...type.children],
});

const SCENARIOS: readonly [string, readonly WorkTypeDefinition[]][] = [
  ["work-default", WORK_TYPES],
  ["research", researchTypes],
];

it.each(SCENARIOS)("declares the types the %s template declares", (id, mine) => {
  expect(mine.map(shape)).toEqual(template(id).map(shape));
});

it.each(SCENARIOS)("shows the %s template's own word for every state", (id, mine) => {
  const unexpected: string[] = [];
  for (const declared of template(id)) {
    const resolved = mine.find((type) => type.id === declared.id)!;
    const allowed = BOARD_COLUMN_WORDS[declared.id] ?? [];
    for (const state of declared.states)
      if (resolved.stateLabels[state] !== declared.stateLabels[state] && !allowed.includes(state))
        unexpected.push(`${declared.id}.${state}: ${resolved.stateLabels[state]}`);
  }
  expect(unexpected).toEqual([]);
});

it.each(SCENARIOS)("offers the %s template under the name that template carries", (id) => {
  const offered = mockTemplates.find((entry) => entry.id === id)!;
  const declared = document(id);
  expect([offered.title, offered.description]).toEqual([declared.name, declared.description]);
});

/*
 * The other half of what `projectTemplates()` previews. The real Host derives it
 * from the packaged files — every `views.*.label` of `definition.yaml` in
 * declared order, every collection title of `template.json` — so the mock has to
 * offer the same words in the same order under the same ids. `work-default`'s
 * views were four words the demo renders rather than the template's seven, and
 * nothing compared them.
 */
const IDS: readonly MockTemplateId[] = ["work-default", "research"];

const viewsOf = (id: string): [string, string][] =>
  Object.entries((document(id).views ?? {}) as Record<string, { label?: string }>).map(
    ([viewId, view]) => [viewId, view.label ?? viewId],
  );

const collectionsOf = (id: string): [string, string][] => {
  const manifest = JSON.parse(
    readFileSync(
      new URL(`../../../resources/templates/${id}/template.json`, import.meta.url),
      "utf8",
    ),
  ) as { collections?: readonly { id: string; title: string }[] };
  return (manifest.collections ?? []).map((entry) => [entry.id, entry.title]);
};

it.each(IDS)("previews the views the %s template declares, in its order", (id) => {
  const declared = viewsOf(id);
  expect(templateViews(id).map((pair) => [...pair])).toEqual(declared);
  expect(mockTemplates.find((entry) => entry.id === id)!.views).toEqual(
    declared.map(([, label]) => label),
  );
});

it.each(IDS)("previews the collections the %s template packages", (id) => {
  const declared = collectionsOf(id);
  expect(templateCollections(id).map((pair) => [...pair])).toEqual(declared);
  expect(mockTemplates.find((entry) => entry.id === id)!.collections).toEqual(
    declared.map(([, title]) => title),
  );
});

/*
 * `records.ts` writes `.work/definition.yaml` as text, which is a second place
 * that knows this format (the Host round-trips the real document through
 * `yaml.stringify`). Collapsing it needs a renderer in `@align/contracts`, where
 * `yaml` resolves; until then this is the gate. What the mirror writes has to
 * read back — through the one parser, not a second one — as the definition the
 * mock is actually running, so a dropped `state_labels` block or a column the
 * file does not mention fails here instead of surfacing as raw state ids in the
 * file a person opens.
 */
it("mirrors the running definition so the one parser reads it back", async () => {
  const host = new MockHost({ tickMs: 0 });
  try {
    const mirrored = workDefinitionDocument(await host.readFile(".work/definition.yaml"));
    expect(parseWorkDefinitionTypes(mirrored)).toEqual(WORK_TYPES);
    const tables = (mirrored.tables ?? {}) as Record<
      string,
      { title?: string; node_type?: string; columns?: { key?: string; label?: string }[] }
    >;
    const live = await host.tables();
    expect(Object.keys(tables)).toEqual(live.map((t) => t.id));
    for (const t of live) {
      const block = tables[t.id]!;
      expect([block.title, block.node_type]).toEqual([t.title, t.nodeType]);
      expect((block.columns ?? []).map((c) => [c.key, c.label])).toEqual(
        t.columns.map((c) => [c.key, c.label]),
      );
    }
  } finally {
    host.dispose();
  }
});
