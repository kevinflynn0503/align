/*
 * Code-drawn product diagrams. Each one is plain HTML/SVG rendered from copy,
 * animated only while it is on screen, and shown in its settled final state
 * when the visitor prefers reduced motion.
 */
import type { DiagramCopy, McpCall, SkillCard } from "./copy.js";
import { esc } from "./html.js";

/* ── Illustrations: product concepts, drawn as pictures rather than UI ─── */

const AVATAR: Record<string, string> = { ada: "Ada", bob: "Bob", cy: "Cy" };

const avatar = (id: string, size = 26) =>
  `<img class="il-avatar" src="./avatars/${id}.svg" alt="" width="${size}" height="${size}" />`;

const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const mx = (x1 + x2) / 2;
  return `M${x1} ${y1} C${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
};

/** Position helper: the stage is a 600×420 box, children are placed in its units. */
const at = (x: number, y: number, w?: number) =>
  `left:${((x / 600) * 100).toFixed(2)}%;top:${((y / 420) * 100).toFixed(2)}%;${w ? `width:${((w / 600) * 100).toFixed(2)}%;` : ""}`;

/* ── Skills: a fan of cards an agent carries into every run ─────────── */

export function renderSkills(skills: readonly SkillCard[]): string {
  const n = skills.length;
  return `
<div class="il il-skills" data-dia="skills">
  <div class="il-fan">
    ${skills
      .map((sk, i) => {
        const angle = (i - (n - 1) / 2) * 9;
        return `
    <div class="il-skill" style="--a:${angle.toFixed(1)}deg;--i:${i}">
      <span class="il-skill-name">${esc(sk.name)}</span>
      <span class="il-skill-body">${esc(sk.body)}</span>
      <span class="il-skill-id mono">${esc(sk.id)}</span>
    </div>`;
      })
      .join("")}
  </div>
  <div class="il-carrier">${avatar("ada", 44)}</div>
</div>`;
}

/* ── Files: two folders — what is versioned, what stays on this machine ─ */

export function renderFiles(d: DiagramCopy): string {
  const folder = (
    cls: string,
    root: string,
    note: string,
    rows: readonly (readonly [string, string])[],
  ) => `
  <div class="il-folder ${cls}">
    <div class="il-folder-tab mono">${esc(root)}</div>
    <div class="il-folder-papers">
      ${rows
        .map(
          ([name, desc], i) =>
            `<div class="il-paper" style="--i:${i}"><span class="mono">${esc(name)}</span><i>${esc(desc)}</i></div>`,
        )
        .join("")}
    </div>
    <div class="il-folder-note">${esc(note)}</div>
  </div>`;
  return `
<div class="il il-files" data-dia="files">
  ${folder("is-repo", ".work/", d.files.repoNote, d.files.repo)}
  ${folder("is-home", "~/.align/", d.files.homeNote, d.files.home)}
</div>`;
}

/* ── align MCP: one run, call by call ──────────────────────────────── */

export function renderMcp(label: string, agent: string, calls: readonly McpCall[]): string {
  return `
<div class="dia dia-mcp" data-dia="mcp">
  <div class="mcp-head">
    <span class="mcp-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <span class="mcp-label mono">${esc(label)}</span>
  </div>
  <div class="mcp-agent">${esc(agent)}</div>
  <ol class="mcp-calls">
    ${calls
      .map(
        (c, i) => `
    <li class="mcp-call" data-call="${i}">
      <span class="mcp-tool mono">${esc(c.tool)}</span>
      <span class="mcp-arg">${esc(c.arg)}</span>
      <span class="mcp-result">${esc(c.result)}</span>
    </li>`,
      )
      .join("")}
  </ol>
</div>`;
}

/* ── Playback ──────────────────────────────────────────────────────── */

export function initDiagrams(d: DiagramCopy): void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stops: (() => void)[] = [];

  const whenVisible = (el: Element, start: () => () => void) => {
    let stop: (() => void) | null = null;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && !stop) stop = start();
          if (!e.isIntersecting && stop) {
            stop();
            stop = null;
          }
        }
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    stops.push(() => io.disconnect());
  };

  const loop = (ms: number, tick: (n: number) => void) => {
    let n = 0;
    tick(n);
    const id = window.setInterval(() => tick(++n), ms);
    return () => window.clearInterval(id);
  };

  document.querySelectorAll<HTMLElement>("[data-dia]").forEach((el) => {
    if (reduced) {
      el.classList.add("is-settled");
      return;
    }
    whenVisible(el, () => {
      el.classList.add("is-playing");
      return () => el.classList.remove("is-playing");
    });
  });

  const mcp = document.querySelector<HTMLElement>('[data-dia="mcp"]');
  if (mcp) {
    const calls = [...mcp.querySelectorAll<HTMLElement>("[data-call]")];
    const render = (tick: number) => {
      const t = tick % (calls.length + 3);
      calls.forEach((li, i) => {
        li.classList.toggle("is-in", t > i);
        li.classList.toggle("is-current", t === i + 1);
      });
    };
    if (reduced) render(calls.length);
    else whenVisible(mcp, () => loop(1000, render));
  }
}
