/*
 * Feature vignettes: one calm, tinted canvas with a single crisp product
 * fragment floating in it. Fragments reuse the product's own shapes (rows,
 * cards, chips) but stay small and sparse. Only state changes animate.
 */
import type { DiagramCopy, WorkItem, WorkProject, WorkTreeCopy } from "./copy.js";
import { esc } from "./html.js";

const face = (id: string, size = 20) =>
  `<img class="vg-face" src="./avatars/${id}.svg" alt="" width="${size}" height="${size}" />`;

/* ── Work tree: projects → channels → items → sub-tasks, each node with the
   agent assigned to follow it. Drawn as lines and text, no cards. ───────── */

type WtState = "ready" | "run" | "wait" | "review" | "done";

const avatars = (ids: readonly string[]) =>
  ids.length ? `<span class="wt-faces">${ids.map((id) => face(id, 18)).join("")}</span>` : "";

export function workTreeVisual(w: WorkTreeCopy): string {
  let anim = 0;
  const item = (it: WorkItem, depth: number): string => {
    const id = it.cycle ? ` data-cycle="${anim++}"` : "";
    const sub = (it.sub ?? []).map((s) => item(s, depth + 1)).join("");
    return `
      <li class="wt-item" style="--d:${depth}" data-state="${it.s}"${id}>
        <i class="wt-dot" aria-hidden="true"></i>
        <span class="wt-title">${esc(it.title)}</span>
        ${it.p !== undefined ? `<span class="wt-p wt-p${it.p}">P${it.p}</span>` : ""}
        <span class="wt-state" data-state-text>${esc(w.states[it.s])}</span>
        ${avatars(it.who)}
      </li>${sub}`;
  };
  const project = (p: WorkProject) => `
    <div class="wt-project">
      <div class="wt-project-head">
        ${face(p.lead, 30)}
        <b>${esc(p.name)}</b>
      </div>
      ${p.channels
        .map(
          (c) => `
      <div class="wt-channel">
        <div class="wt-channel-head"><span class="wt-hash">#</span><b>${esc(c.name)}</b>${face(c.owner, 18)}</div>
        <ul class="wt-items">${c.items.map((it) => item(it, 0)).join("")}</ul>
      </div>`,
        )
        .join("")}
    </div>`;
  return `
<div class="wt" data-vg="worktree">
  <div class="wt-front">
    ${face("desk", 34)}
    <b>${esc(w.front.name)}</b>
  </div>
  <div class="wt-projects">${w.projects.map(project).join("")}</div>
</div>`;
}

// Items marked `cycle` advance through these states, each on its own offset.
const CYCLE: readonly WtState[] = ["ready", "run", "run", "review", "done", "done"];

function stepWorkTree(el: HTMLElement, w: WorkTreeCopy, tick: number): void {
  el.querySelectorAll<HTMLElement>("[data-cycle]").forEach((li) => {
    const offset = Number(li.dataset.cycle) * 2;
    const s = CYCLE[(tick + offset) % CYCLE.length]!;
    li.dataset.state = s;
    const text = li.querySelector<HTMLElement>("[data-state-text]");
    if (text) text.textContent = w.states[s];
  });
}

/* ── Playback: only while on screen; settled when motion is reduced ─── */

export function initVignettes(_d: DiagramCopy, w: WorkTreeCopy): void {
  const tree = document.querySelector<HTMLElement>('[data-vg="worktree"]');
  if (!tree) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    stepWorkTree(tree, w, 4);
    return;
  }
  let id = 0;
  let n = 0;
  new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting && !id) {
          stepWorkTree(tree, w, n);
          id = window.setInterval(() => stepWorkTree(tree, w, ++n), 1500);
        } else if (!e.isIntersecting && id) {
          window.clearInterval(id);
          id = 0;
        }
      }
    },
    { threshold: 0.3 },
  ).observe(tree);
}
