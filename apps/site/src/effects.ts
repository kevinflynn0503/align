import type { DiagramCopy, WorkTreeCopy } from "./copy.js";
import { initDiagrams } from "./diagrams.js";
import { initHow } from "./how.js";
import { initVignettes } from "./vignettes.js";
import { mountSkyCanvases } from "./sky.js";

export function initEffects(dia: DiagramCopy, workTree: WorkTreeCopy): void {
  mountSkyCanvases();
  initDiagrams(dia);
  initVignettes(dia, workTree);
  initHow();
  initHeader();
  initBlurEntrance();
  initScrollMotion();
  initScrollReveals();
  initCopyCommand();
  void initGithubStars();
  initFrameScroll();
}

/** Scroll the page when an embedded demo frame hands back a wheel turn it cannot use. */
function initFrameScroll(): void {
  const frames = () => [...document.querySelectorAll<HTMLIFrameElement>("iframe.product-frame")];
  window.addEventListener("message", (event) => {
    const data = event.data as { readonly type?: unknown; readonly deltaY?: unknown } | null;
    if (!data || data.type !== "align-demo-wheel" || typeof data.deltaY !== "number") return;
    if (!frames().some((f) => f.contentWindow === event.source)) return;
    window.scrollBy({ top: data.deltaY, behavior: "auto" });
  });
}

function initHeader(): void {
  const header = document.querySelector<HTMLElement>("[data-header]");
  const sync = () => header?.classList.toggle("is-scrolled", window.scrollY > 16);
  sync();
  window.addEventListener("scroll", sync, { passive: true });

  const btn = document.querySelector<HTMLButtonElement>("[data-menu-btn]");
  const menu = document.querySelector<HTMLElement>("[data-mobile-menu]");
  if (!btn || !menu) return;
  btn.addEventListener("click", () => {
    const open = btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-expanded", String(!open));
    menu.hidden = open;
  });
  menu.querySelectorAll("a").forEach((a) =>
    a.addEventListener("click", () => {
      btn.setAttribute("aria-expanded", "false");
      menu.hidden = true;
    }),
  );
}

function initBlurEntrance(): void {
  requestAnimationFrame(() => {
    document.querySelectorAll<HTMLElement>("[data-enter]").forEach((el) => {
      el.dataset.open = "true";
    });
  });
}

function initScrollMotion(): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const sky = document.querySelector<HTMLElement>("[data-hero-parallax]");
  const win = document.querySelector<HTMLElement>("[data-scroll-lift]");
  let raf = 0;

  const update = () => {
    raf = 0;
    const y = window.scrollY;
    if (sky && y < 1200) {
      sky.style.transform = `translate3d(0, ${(y * 0.14).toFixed(1)}px, 0)`;
    }
    if (win) {
      const rect = win.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const p = Math.max(0, Math.min(1, (vh * 0.94 - rect.top) / (vh * 0.56)));
      const eased = 1 - Math.pow(1 - p, 3);
      const scale = 0.976 + eased * 0.024;
      const ty = (1 - eased) * 16;
      win.style.transform = `translate3d(0, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
    }
  };

  const onScroll = () => {
    if (!raf) raf = requestAnimationFrame(update);
  };
  update();
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
}

function initScrollReveals(): void {
  const els = [...document.querySelectorAll<HTMLElement>("[data-reveal]")];
  if (els.length === 0) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    els.forEach((el) => el.classList.add("is-visible"));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add("is-visible");
          io.unobserve(e.target);
        }
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.06 },
  );
  els.forEach((el) => io.observe(el));
}

function initCopyCommand(): void {
  const btn = document.querySelector<HTMLButtonElement>("[data-copy-btn]");
  const src = document.querySelector<HTMLElement>("[data-copy-text]");
  if (!btn || !src) return;
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(src.textContent?.trim() ?? "");
      const prev = btn.dataset.labelCopy ?? "Copy";
      btn.textContent = btn.dataset.labelCopied ?? "Copied";
      window.setTimeout(() => {
        btn.textContent = prev;
      }, 1600);
    } catch {
      // Ignore clipboard failure.
    }
  });
}

function formatStarCount(count: number): string {
  if (count >= 1000) {
    return `${(count / 1000).toFixed(count >= 10_000 ? 0 : 1).replace(/\.0$/, "")}k`;
  }
  return String(count);
}

async function initGithubStars(): Promise<void> {
  const repoEl = document.querySelector<HTMLElement>("[data-gh-repo]");
  const repo = repoEl?.dataset.ghRepo;
  if (!repo) return;
  const targets = [...document.querySelectorAll<HTMLElement>("[data-gh-stars]")];
  if (targets.length === 0) return;

  const cacheKey = `align.gh.stars:${repo}`;
  const apply = (count: number) => {
    if (!Number.isFinite(count) || count <= 0) return;
    const text = formatStarCount(count);
    for (const el of targets) el.textContent = text;
  };

  const cached = Number(sessionStorage.getItem(cacheKey));
  if (cached > 0) {
    apply(cached);
    return;
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return;
    const data = (await res.json()) as { readonly stargazers_count?: unknown };
    if (typeof data.stargazers_count === "number" && data.stargazers_count > 0) {
      sessionStorage.setItem(cacheKey, String(data.stargazers_count));
      apply(data.stargazers_count);
    }
  } catch {
    // Offline or unpublished repository: keep the clean Star label.
  }
}
