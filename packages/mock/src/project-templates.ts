import type { ProjectConfiguration, ProjectTemplate, WorkTypeDefinition } from "@align/contracts";
import { baseTableColumns, defaultTables, workTypesFromDefinition } from "@align/contracts";
import type { MockState } from "./state.js";
import { STATE_LABELS, WORK_TYPES, workTable } from "./work-types.js";
import { mirrorDefinition } from "./records.js";

/*
 * The research scenario's declaration, in the shape of
 * `resources/templates/research/definition.yaml`: its types, their states and
 * which types hang under which are that template's, verbatim. Like the demo
 * project's own declaration (`work-types.ts`) it is a DECLARATION, resolved by
 * the one authority (`workTypesFromDefinition`) rather than hand-written in its
 * resolved form — that second, resolved copy was where a label could drift
 * without anything noticing.
 *
 * Two things are the mock's own and are marked as such. The template declares
 * no `state_labels` at all, so a project made from it shows `active` and `draft`
 * as those raw words; the demo has to read as Chinese, so it names the shared
 * words once (`STATE_LABELS`) and reuses the demo's task type as declared. The
 * mock cannot read the template file: it runs in the browser (the showcase and
 * `pnpm --filter @align/ui dev` load it) and has no filesystem.
 */
const RESEARCH_DEFINITION = {
  state_labels: STATE_LABELS,
  types: {
    project: {
      label: "项目",
      role: "project",
      states: ["active", "archived"],
      children: ["research", "experiment", "task"],
    },
    research: {
      label: "调研",
      role: "work",
      states: ["question", "investigating", "concluded"],
      state_labels: { question: "待研究", investigating: "研究中", concluded: "已形成结论" },
      children: ["experiment", "task"],
    },
    experiment: {
      label: "实验",
      role: "work",
      states: ["planned", "testing", "evaluated"],
      state_labels: { planned: "待实验", testing: "实验中", evaluated: "已评估" },
      children: ["task"],
    },
  },
} as const;

/**
 * The research scenario's types, in the template's declared order. The task
 * type is the demo's own, by reference: the template declares the same states
 * and children for it, and a copy here is exactly the drift this file had.
 */
export const researchTypes: readonly WorkTypeDefinition[] = [
  ...workTypesFromDefinition(RESEARCH_DEFINITION),
  WORK_TYPES.find((type) => type.id === "task")!,
];

/** The two scenarios the mock offers, under the ids their packaged templates carry. */
export type MockTemplateId = "work-default" | "research";

type Named = readonly (readonly [id: string, word: string])[];

/*
 * What each packaged template declares beyond its types: the `views` block of
 * `resources/templates/<id>/definition.yaml` and the collections of that
 * template's `template.json`, as the id paired with the word it carries.
 *
 * `projectTemplates()` is a PREVIEW of the packaged definition, not a
 * description of what the demo renders: the real Host returns every
 * `views.*.label` in declared order and every collection title, so these are the
 * template's own views — `work-default` declares seven, while the mock's own
 * development scenario renders four (`mock.ts`). Those are two different facts
 * and this one belongs to the template. The mock cannot read the files, so
 * `template-drift.test.ts` compares both sides against them on disk: a renamed,
 * reordered, added or dropped view or collection fails there.
 */
const TEMPLATE_VIEWS: Readonly<Record<MockTemplateId, Named>> = {
  "work-default": [
    ["structure", "产品与架构"],
    ["work", "事情树"],
    ["context", "上下文"],
    ["requirements", "需求池"],
    ["tasks", "任务池"],
    ["bugs", "缺陷池"],
    ["feedback", "反馈原文"],
  ],
  research: [
    ["work", "工作"],
    ["investigations", "调研"],
    ["experiments", "实验"],
    ["context", "资料"],
  ],
};

const TEMPLATE_COLLECTIONS: Readonly<Record<MockTemplateId, Named>> = {
  "work-default": [["feedback", "反馈原文"]],
  research: [],
};

const words = (entries: Named): readonly string[] => entries.map(([, word]) => word);

/** The declared views and collections, for the comparison against the templates on disk. */
export const templateViews = (id: MockTemplateId): Named => TEMPLATE_VIEWS[id];
export const templateCollections = (id: MockTemplateId): Named => TEMPLATE_COLLECTIONS[id];

export const mockTemplates: readonly ProjectTemplate[] = [
  {
    id: "work-default",
    version: "1",
    title: "独立开发",
    description: "一个人与 AI 持续完成设计、开发、验证和交付。",
    types: WORK_TYPES.map((entry) => entry.label),
    views: words(TEMPLATE_VIEWS["work-default"]),
    collections: words(TEMPLATE_COLLECTIONS["work-default"]),
  },
  {
    id: "research",
    version: "1",
    title: "研究项目",
    description: "围绕问题开展调研和实验，保留证据与结论。",
    types: researchTypes.map((entry) => entry.label),
    views: words(TEMPLATE_VIEWS.research),
    collections: words(TEMPLATE_COLLECTIONS.research),
  },
];

export function researchConfiguration(state: MockState): ProjectConfiguration["definition"] {
  return {
    path: ".work/definition.yaml",
    name: "研究项目",
    description: mockTemplates[1]!.description,
    scenario: "research",
    typeIds: researchTypes.map((type) => type.id),
    views: [
      {
        id: "work",
        label: "工作",
        purpose: "",
        source: "nodes",
        renderer: "work",
        workModes: ["tree"],
        roles: ["work", "task"],
        sidebarNavigationId: "work",
      },
      ...[...state.tables.values()].map((table) => ({
        id: table.id,
        label: table.title,
        purpose: "",
        source: "nodes",
        renderer: "table" as const,
        tableId: table.id,
        types: [table.nodeType!],
        sidebarNavigationId: `view:${table.id}` as const,
      })),
      {
        id: "context",
        label: "资料",
        purpose: "",
        source: "context",
        renderer: "context",
        sidebarNavigationId: "context",
      },
    ],
  };
}

export function initializeResearch(state: MockState) {
  state.project = { ...state.project!, workTypes: researchTypes };
  state.areas.clear();
  state.tasks.clear();
  state.tables.clear();
  state.files.clear();
  state.canvases.clear();
  state.unregisteredContext.clear();
  const id = state.project.id;
  state.areas.set(id, {
    id,
    title: state.project.name,
    parentId: null,
    owner: null,
    paths: [],
    dir: "",
    summary: "",
    docs: [],
    workType: "project",
    workState: "active",
  });
  for (const [id, typeId, title, fields] of [
    ["investigations", "research", "调研", ["evidence", "证据"]],
    ["experiments", "experiment", "实验", ["hypothesis", "假设"]],
  ] as const) {
    const type = researchTypes.find((entry) => entry.id === typeId)!;
    state.tables.set(id, {
      id,
      title,
      nodeType: typeId,
      columns: [
        ...baseTableColumns.map((column) =>
          column.key === "status"
            ? {
                ...column,
                type: "select" as const,
                options: type.states,
                optionLabels: type.stateLabels,
              }
            : column,
        ),
        { key: fields[0], label: fields[1], type: "text" },
      ],
      rows: [],
    });
  }
  mirrorDefinition(state);
}

export function initializeDevelopment(state: MockState) {
  state.project = { ...state.project!, workTypes: WORK_TYPES };
  state.areas.clear();
  state.tasks.clear();
  state.tables.clear();
  state.files.clear();
  state.canvases.clear();
  state.unregisteredContext.clear();
  const id = state.project.id;
  state.areas.set(id, {
    id,
    title: state.project.name,
    parentId: null,
    owner: null,
    paths: [],
    dir: "",
    summary: "",
    docs: [],
    workType: "project",
    workState: "active",
  });
  for (const table of defaultTables()) state.tables.set(table.id, workTable(table));
  state.files.set(
    ".work/feedback/index.json",
    JSON.stringify({ schema: "align-feedback/v1", sources: [], assets: [], items: [] }),
  );
  mirrorDefinition(state);
}
