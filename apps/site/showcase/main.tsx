import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@align/ui/styles.css";
import "./showcase.css";

const SCENES = ["capture", "canvas", "requirements", "board", "table"] as const;
type Scene = (typeof SCENES)[number];

const NOTE_PATH = ".work/notes/tag-filter.md";
const REQUIREMENT_ID = "R-note-tag-filter";
const CONVERSATION_ID = "note-tag-question";
const MATERIAL_ID = "material-note-feedback";

function referenceScreenshot(language: "zh" | "en"): string {
  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 420;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The reference image could not be prepared");
  context.fillStyle = "#f4f5f7";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#ffffff";
  context.fillRect(42, 36, 636, 348);
  context.fillStyle = "#2b2b2e";
  context.font = "600 30px system-ui";
  context.fillText(language === "en" ? "Project notes" : "项目笔记", 76, 88);
  const tags = language === "en" ? ["All", "Research", "Design"] : ["全部", "研究", "设计"];
  context.font = "500 18px system-ui";
  tags.forEach((tag, index) => {
    const x = 76 + index * 112;
    context.fillStyle = index === 1 ? "#6d7ff5" : "#eeeeF2";
    context.fillRect(x, 112, 92, 36);
    context.fillStyle = index === 1 ? "#ffffff" : "#4b4b50";
    context.fillText(tag, x + 16, 137);
  });
  const rows =
    language === "en"
      ? ["Interview notes", "Filter interaction", "Release checklist"]
      : ["访谈记录", "筛选交互", "发布检查清单"];
  rows.forEach((row, index) => {
    const y = 190 + index * 58;
    context.fillStyle = "#f7f7f9";
    context.fillRect(76, y - 28, 552, 42);
    context.fillStyle = "#3c3c3c";
    context.font = "18px system-ui";
    context.fillText(row, 92, y);
  });
  return canvas.toDataURL("image/png");
}

const params = new URLSearchParams(location.search);
const initialScene = SCENES.includes(params.get("scene") as Scene)
  ? (params.get("scene") as Scene)
  : "capture";
const lang = params.get("lang") === "en" ? "en" : "zh";
const theme = params.get("theme") === "dark" ? "dark" : "light";

if (lang === "en") {
  document.title = "Align · Simulated workbench";
  const badge = document.querySelector<HTMLElement>(".showcase-badge");
  if (badge) badge.textContent = "Demo project · simulated execution";
  const failureTitle = document.querySelector<HTMLElement>("#showcase-failure h1");
  const failureReason = document.querySelector<HTMLElement>("[data-failure-reason]");
  const reload = document.querySelector<HTMLButtonElement>("[data-showcase-reload]");
  if (failureTitle) failureTitle.textContent = "The demo did not load";
  if (failureReason) failureReason.textContent = "Reload the demo and try again.";
  if (reload) reload.textContent = "Reload demo";
}

const memory = new Map<string, string>([
  ["align.lang", lang],
  ["align.theme", theme],
]);
const storage: Storage = {
  get length() {
    return memory.size;
  },
  key: (index) => [...memory.keys()][index] ?? null,
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, String(value)),
  removeItem: (key) => void memory.delete(key),
  clear: () => memory.clear(),
};
Object.defineProperty(window, "localStorage", { value: storage, configurable: true });

const sceneLocation = (scene: Scene) => {
  switch (scene) {
    case "capture":
      return { nav: "notes", view: "board", file: NOTE_PATH };
    case "canvas":
      return { nav: "space", view: "board", file: null };
    case "requirements":
      return { nav: "reqs", view: "table", file: null };
    case "board":
      return { nav: "tasks", view: "board", file: null };
    case "table":
      return { nav: "tasks", view: "table", file: null };
  }
};

function rememberScene(scene: Scene): void {
  const location = { ...sceneLocation(scene), panel: { kind: "none" } };
  memory.set(
    "align.ui",
    JSON.stringify({
      tabs: [{ id: "tab-showcase", location }],
      activeTab: 0,
      recentTabs: ["tab-showcase"],
    }),
  );
}
rememberScene(initialScene);

let Workbench: (typeof import("@align/ui"))["Workbench"];
let MockHost: (typeof import("@align/mock"))["MockHost"];

async function seedShowcase() {
  const host = new MockHost({ tickMs: 0 });
  const project = await host.project();
  if (!project) throw new Error("The showcase project could not be created");
  const repoRoot = project.repoRoot;

  for (const task of await host.tasks()) await host.deleteTask(task.id);
  for (const table of await host.tables()) {
    for (const row of table.rows) await host.deleteRow(table.id, row.id);
  }
  await host.updateProject({
    name: lang === "en" ? "Notes experience" : "笔记体验改进",
    language: lang,
    checks: ["pnpm typecheck", "pnpm test"],
  });

  const image = await host.addProjectImage?.({ dataUrl: referenceScreenshot(lang) }, repoRoot);
  if (!image) throw new Error("The reference image could not be saved");
  const imageLink = `../assets/${image.path.split("/").at(-1)}`;
  const note =
    lang === "en"
      ? `# Add tag filters to notes

## Original material

Once notes accumulate, finding research and design decisions takes too long.

- Let people add short tags such as \`research\` and \`design\`.
- Filter without moving or duplicating the original note.
- Keep the empty and no-result states understandable.

## Acceptance ideas

Keyboard users can add, remove, and filter tags. Reloading keeps the same labels.

![Tag filter reference](${imageLink})
`
      : `# 给笔记加标签筛选

## 原始材料

笔记多起来以后，研究记录和设计决定很难快速找回。

- 可以添加「研究」「设计」等短标签；
- 筛选不移动、不复制原笔记；
- 空状态和无结果状态都要容易理解。

## 验收想法

键盘可以添加、删除和筛选标签；重新打开后标签保持一致。

![标签筛选参考图](${imageLink})
`;
  await host.writeProjectContent?.(NOTE_PATH, note, repoRoot, null);

  const requirement = await host.saveRow("requirements", {
    id: REQUIREMENT_ID,
    values: {
      title: lang === "en" ? "Filter notes by tags" : "按标签筛选笔记",
      status: "in_progress",
      area: project.id,
      assignee: "ada",
      desc:
        lang === "en"
          ? "Add editable tags and a multi-select filter while preserving the source note."
          : "为笔记增加可编辑标签和多选筛选，同时保留原始笔记。",
      source: lang === "en" ? "Research note" : "研究笔记",
      priority: lang === "en" ? "High" : "高",
    },
  });
  const task = await host.rowToTask("requirements", requirement.id);
  await host.updateTask(task.id, {
    workState: "in_progress",
    assignee: { kind: "agent", id: "ada" },
    ownerLabel: "Ada",
    acceptance:
      lang === "en"
        ? "Tags persist after reopening; keyboard filtering and no-result states are covered."
        : "标签重开后保留；键盘筛选和无结果状态均有检查。",
  });

  await host.saveConversation?.(
    {
      id: CONVERSATION_ID,
      title: lang === "en" ? "How should tag filtering work?" : "标签筛选应该怎样工作？",
      draft:
        lang === "en"
          ? "Use the note and feedback on this canvas to outline a minimal first version."
          : "结合画布上的笔记和反馈，整理一个最小可用的首版方案。",
      agentId: "ada",
      workId: REQUIREMENT_ID,
      sources: [
        { ref: { kind: "note", id: "tag-filter" } },
        { ref: { kind: "canvas", id: MATERIAL_ID } },
      ],
    },
    null,
    repoRoot,
  );

  const space = {
    version: 2,
    nodes: [
      {
        id: MATERIAL_ID,
        type: "text",
        position: { x: 70, y: 80 },
        data: {
          kind: "text",
          text:
            lang === "en"
              ? "Reader feedback\nI need a quick way to find research and design notes."
              : "试用反馈\n我想快速找到研究记录和设计决定。",
        },
        style: { width: 300, height: 130 },
      },
      {
        id: "note-tag-filter",
        type: "note",
        position: { x: 400, y: 70 },
        data: { kind: "note", path: NOTE_PATH, autoHeight: false },
        style: { width: 360, height: 240 },
      },
      {
        id: "image-tag-filter",
        type: "image",
        position: { x: 70, y: 270 },
        data: {
          kind: "image",
          path: image.path,
          alt:
            lang === "en"
              ? "A synthetic note tag-filter reference"
              : "一张合成的笔记标签筛选参考图",
        },
        style: { width: 300, height: 180 },
      },
      {
        id: "conversation-tag-filter",
        type: "conversation",
        position: { x: 400, y: 370 },
        data: { kind: "conversation", conversationId: CONVERSATION_ID },
        style: { width: 340, height: 180 },
      },
      {
        id: "work-tag-filter",
        type: "work",
        position: { x: 830, y: 90 },
        data: { kind: "work", workKind: "node", workId: REQUIREMENT_ID },
        style: { width: 300, height: 170 },
      },
      {
        id: "task-tag-filter",
        type: "work",
        position: { x: 830, y: 350 },
        data: { kind: "work", workKind: "task", workId: task.id },
        style: { width: 300, height: 170 },
      },
    ],
    edges: [],
    viewport: { x: 30, y: 70, zoom: 0.78 },
  };
  await host.writeProjectContent?.(
    ".work/space.json",
    `${JSON.stringify(space, null, 2)}\n`,
    repoRoot,
    null,
  );
  return host;
}

const root = document.getElementById("root");
const failure = document.getElementById("showcase-failure");
if (!root || !failure) throw new Error("Showcase roots are missing");
failure
  .querySelector<HTMLButtonElement>("[data-showcase-reload]")
  ?.addEventListener("click", () => location.reload());

let currentScene = initialScene;
let host: Awaited<ReturnType<typeof seedShowcase>> | null = null;
let reactRoot: ReturnType<typeof createRoot> | null = null;

function send(type: "ready" | "scene" | "interaction" | "exit", scene = currentScene): void {
  if (window.parent === window) return;
  window.parent.postMessage(
    { source: "align-site-showcase", type: `align:showcase-${type}`, scene },
    location.origin,
  );
}

function renderScene(scene: Scene): void {
  if (!host || !reactRoot) return;
  currentScene = scene;
  rememberScene(scene);
  reactRoot.render(
    <StrictMode>
      <Workbench key={scene} host={host} />
    </StrictMode>,
  );
  send("scene");
}

try {
  [{ Workbench }, { MockHost }] = await Promise.all([import("@align/ui"), import("@align/mock")]);
  host = await seedShowcase();
  reactRoot = createRoot(root);
  renderScene(initialScene);
  requestAnimationFrame(() => requestAnimationFrame(() => send("ready")));
} catch (error) {
  root.hidden = true;
  failure.hidden = false;
  const reason = failure.querySelector<HTMLElement>("[data-failure-reason]");
  if (reason) reason.textContent = error instanceof Error ? error.message : String(error);
}

window.addEventListener("message", (event) => {
  if (
    event.origin !== location.origin ||
    event.source !== window.parent ||
    event.data?.source !== "align-site-showcase" ||
    event.data?.type !== "align:showcase-scene" ||
    !SCENES.includes(event.data.scene as Scene)
  )
    return;
  renderScene(event.data.scene as Scene);
});

document.addEventListener("pointerdown", () => send("interaction"), true);
document.addEventListener(
  "keydown",
  (event) => {
    if (event.key === "Escape") send("exit");
    else send("interaction");
  },
  true,
);

window.addEventListener(
  "pagehide",
  () => {
    reactRoot?.unmount();
    host?.dispose();
  },
  { once: true },
);
