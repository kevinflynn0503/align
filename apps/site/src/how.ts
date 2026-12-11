/*
 * "How it is used" visuals for the core features. Same drawing language as
 * the work tree: text, hairlines and flat marks taken from the product, no
 * tinted canvases or floating cards. Each one plays a short usage loop.
 */
import type { HowCopy } from "./copy.js";
import { esc } from "./html.js";
import { mark } from "./marks.js";

const face = (id: string, size = 20) =>
  `<img class="hw-face" src="./avatars/${id}.svg" alt="" width="${size}" height="${size}" />`;

const DOC = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.75h5.2L12.5 5v9.25H4z M9 1.9V5.2h3.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
const IMG = `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="m3 12 3.5-3.5 2.5 2.5 2-2 2 2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`;

/* Context: directory grouped by status → @-references in a new task. */
export function contextHow(h: HowCopy): string {
  const c = h.ctx;
  const adopted = c.groups[0]?.items ?? [];
  return `
<div class="hw hw-ctx" data-hw="ctx">
  <div class="hw-dir">
    <div class="hw-label">${esc(c.label)}</div>
    ${adopted
      .map(
        (it, i) =>
          `<div class="hw-doc"${i < 2 ? ` data-ref="${i}"` : ""}>${DOC}<span>${esc(it.t)}</span>${it.m ? `<small>${esc(it.m)}</small>` : ""}</div>`,
      )
      .join("")}
  </div>
  <div class="hw-field">
    <span>${esc(c.prompt)}</span>
    ${c.refs.map((r, i) => `<span class="hw-ref" data-chip="${i}">${DOC}${esc(r)}</span>`).join("")}
    <span class="hw-ref is-image" data-chip="${c.refs.length}">${IMG}${esc(c.image)}</span>
  </div>
  <div class="hw-send">${face("ada", 18)}<span>${esc(c.send)}</span></div>
</div>`;
}

/* Queue: agents waiting on you; handling an item lets that agent continue. */
export function queueHow(h: HowCopy): string {
  const q = h.queue;
  return `
<div class="hw hw-queue" data-hw="queue">
  <div class="hw-label">${esc(q.title)} <span class="hw-count mono" data-count>${q.items.length}</span></div>
  ${q.items
    .map(
      (it, i) => `
  <div class="hw-req" data-req="${i}">
    ${face(q.agents[i]?.who ?? "ada", 22)}
    <span class="hw-req-text"><span class="hw-kind">${esc(it.kind)}</span>${esc(it.title)}</span>
    <span class="hw-action">${esc(it.action)}</span>
  </div>`,
    )
    .join("")}
</div>`;
}

/* App: ask in chat → the app appears as a tab on the channel. */
export function appHow(h: HowCopy): string {
  const a = h.app;
  return `
<div class="hw hw-app" data-hw="app">
  <div class="hw-chat">
    <div class="hw-msg is-me">${face("you", 20)}<span>${esc(a.ask)}</span></div>
    <div class="hw-msg" data-step="1">${face("ada", 20)}<span>${esc(a.reply)}</span></div>
  </div>
  <div class="hw-channel" data-step="2">
    <div class="hw-tabs">
      <b># ${esc(a.channel)}</b>
      ${a.tabs.map((t) => `<span>${esc(t)}</span>`).join("")}
      <span class="is-app">${esc(a.app)}</span>
    </div>
    <div class="hw-checklist">
      ${a.rows.map((r, i) => `<div class="hw-check" style="--i:${i}"><i aria-hidden="true"></i>${esc(r)}</div>`).join("")}
    </div>
  </div>
  <div class="hw-foot"><span class="mono">my-dsh-plugin/</span><span>→ ${esc(a.dsh)}</span></div>
</div>`;
}

/* Agents: detected CLIs with their status, then assigned to a channel. */
export function agentsHow(h: HowCopy): string {
  const c = h.cli;
  return `
<div class="hw hw-cli" data-hw="cli">
  <div class="hw-label">${esc(c.label)}</div>
  ${c.rows
    .map(
      (r) => `
  <div class="hw-cli-row" data-status="${r.s}">
    <span class="hw-mark">${mark(r.id, r.name)}</span>
    <b>${esc(r.name)}</b>
    <span class="mono hw-ver">${esc(r.ver)}</span>
    <span class="hw-status">${esc(c.states[r.s])}</span>
    <span class="hw-hint">${r.s === "ok" ? `${esc(c.model)} · ${esc(c.perm)}` : esc(c.hints[r.s])}</span>
  </div>`,
    )
    .join("")}
  <div class="hw-assign">${face("bob", 20)}<span>${esc(c.assign)}</span></div>
</div>`;
}

/* ── Playback ─────────────────────────────────────────────────────────── */

export function initHow(): void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const loop = (el: HTMLElement, ms: number, tick: (n: number) => void, settled: number) => {
    if (reduced) {
      tick(settled);
      return;
    }
    let id = 0;
    let n = 0;
    new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && !id) {
            el.classList.add("is-playing");
            tick(n);
            id = window.setInterval(() => tick(++n), ms);
          } else if (!e.isIntersecting && id) {
            window.clearInterval(id);
            id = 0;
            el.classList.remove("is-playing");
          }
        }
      },
      { threshold: 0.3 },
    ).observe(el);
  };

  const ctx = document.querySelector<HTMLElement>('[data-hw="ctx"]');
  if (ctx) {
    const chips = [...ctx.querySelectorAll<HTMLElement>("[data-chip]")];
    const refs = [...ctx.querySelectorAll<HTMLElement>("[data-ref]")];
    loop(
      ctx,
      900,
      (n) => {
        const t = n % (chips.length + 4);
        chips.forEach((c, i) => c.classList.toggle("is-in", t > i));
        refs.forEach((r, i) => r.classList.toggle("is-active", t === i + 1));
        ctx.classList.toggle("is-sent", t === chips.length + 1 || t === chips.length + 2);
      },
      99,
    );
  }

  const queue = document.querySelector<HTMLElement>('[data-hw="queue"]');
  if (queue) {
    const reqs = [...queue.querySelectorAll<HTMLElement>("[data-req]")];
    const count = queue.querySelector<HTMLElement>("[data-count]");
    loop(
      queue,
      1100,
      (n) => {
        const t = n % (reqs.length * 2 + 2);
        let left = reqs.length;
        reqs.forEach((r, i) => {
          const pressing = t === i * 2 + 1;
          const done = t > i * 2 + 1;
          r.classList.toggle("is-pressing", pressing);
          r.classList.toggle("is-done", done);
          if (done) left -= 1;
        });
        if (count) count.textContent = String(left);
      },
      99,
    );
  }

  const app = document.querySelector<HTMLElement>('[data-hw="app"]');
  if (app) {
    loop(
      app,
      1300,
      (n) => {
        const t = n % 6;
        app.querySelectorAll<HTMLElement>("[data-step]").forEach((el) => {
          el.classList.toggle("is-in", t >= Number(el.dataset.step));
        });
      },
      5,
    );
  }
}
