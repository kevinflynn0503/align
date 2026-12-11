import { copy, DOCS_URL, MAC_DOWNLOAD, type Copy, type Feature, type Lang } from "./copy.js";
import { renderFiles, renderMcp, renderSkills } from "./diagrams.js";
import { agentsHow, appHow, contextHow, queueHow } from "./how.js";
import { workTreeVisual } from "./vignettes.js";
import { esc } from "./html.js";
import { mark } from "./marks.js";

const GITHUB_ICON = `<svg class="gh-icon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.63 7.63 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>`;

const APPLE_ICON = `<svg class="btn-icon" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M16.37 12.62c-.02-2.3 1.88-3.41 1.97-3.46-1.07-1.57-2.74-1.78-3.33-1.8-1.42-.14-2.77.84-3.49.84-.72 0-1.83-.82-3.01-.8-1.55.02-2.98.9-3.78 2.29-1.61 2.8-.41 6.94 1.16 9.21.77 1.11 1.68 2.36 2.88 2.31 1.16-.05 1.59-.75 2.99-.75 1.39 0 1.79.75 3.01.72 1.24-.02 2.03-1.13 2.79-2.25.88-1.29 1.24-2.54 1.26-2.6-.03-.01-2.42-.93-2.45-3.71zM14.08 5.87c.64-.78 1.07-1.85.95-2.92-.92.04-2.03.61-2.69 1.38-.59.68-1.11 1.77-.97 2.82 1.02.08 2.07-.52 2.71-1.28z"/></svg>`;


const STAR_ICON = `<svg class="star-icon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8 .25a.75.75 0 0 1 .67.42l1.88 3.81 4.21.61a.75.75 0 0 1 .41 1.28l-3.04 2.97.72 4.19a.75.75 0 0 1-1.09.79L8 12.34l-3.76 1.98a.75.75 0 0 1-1.09-.79l.72-4.19L.83 6.37a.75.75 0 0 1 .41-1.28l4.21-.61L7.33.67A.75.75 0 0 1 8 .25Z"/></svg>`;

function buildDemoUrl(
  lang: Lang,
  nav: string,
  opts?: { readonly cview?: "tree" | "context" | "board"; readonly lock?: boolean },
): string {
  const q = new URLSearchParams({
    nav,
    lang,
    theme: "light",
  });
  if (opts?.cview) q.set("cview", opts.cview);
  if (opts?.lock) q.set("lock", "1");
  return `./demo/?${q.toString()}`;
}

function renderGithubStarBtn(c: Copy, className: string): string {
  const href = `https://github.com/${esc(c.githubRepo)}`;
  return `<a class="${className}" href="${href}" target="_blank" rel="noopener" data-gh-repo="${esc(c.githubRepo)}">
    ${GITHUB_ICON}
    <span>GitHub</span>
    <span class="gh-star-pill">${STAR_ICON}<b data-gh-stars>${esc(c.nav.starLabel)}</b></span>
  </a>`;
}

function renderHeader(c: Copy): string {
  const alt: Lang = c.lang === "zh" ? "en" : "zh";
  return `
<header class="site-header" data-header>
  <div class="header-inner">
    <a class="brand" href="#top" aria-label="Align">
      <img src="./brand/align-mark.png" width="28" height="28" alt="" class="brand-logo" />
      <span>Align</span>
    </a>

    <nav class="header-nav" aria-label="${esc(c.nav.menu)}">
      <a href="#why">${esc(c.nav.why)}</a>
      <a href="#features">${esc(c.nav.features)}</a>
      <a href="#plugins">${esc(c.nav.plugins)}</a>
      <a href="#integrations">${esc(c.nav.integrations)}</a>
      <a href="${DOCS_URL}${c.lang === "en" ? "en/" : ""}">${esc(c.nav.docs)}</a>
    </nav>

    <div class="header-actions">
      ${renderGithubStarBtn(c, "gh-nav-btn")}
      <a class="lang-pill" href="?lang=${alt}">${esc(c.nav.switchLabel)}</a>
      <a class="btn btn-primary btn-sm" href="${MAC_DOWNLOAD}">${esc(c.nav.download)}</a>
      <button class="menu-toggle" type="button" aria-expanded="false" aria-label="${esc(c.nav.menu)}" data-menu-btn>
        <span></span><span></span>
      </button>
    </div>
  </div>

  <div class="mobile-drawer" data-mobile-menu hidden>
    <a href="#why">${esc(c.nav.why)}</a>
    <a href="#features">${esc(c.nav.features)}</a>
    <a href="#plugins">${esc(c.nav.plugins)}</a>
    <a href="#integrations">${esc(c.nav.integrations)}</a>
    <a href="${DOCS_URL}${c.lang === "en" ? "en/" : ""}">${esc(c.nav.docs)}</a>
    <a href="https://github.com/${esc(c.githubRepo)}" target="_blank" rel="noopener">GitHub</a>
    <a href="?lang=${alt}">${esc(c.nav.switchLabel)}</a>
  </div>
</header>`;
}

function renderHero(c: Copy): string {
  const heroDemo = buildDemoUrl(c.lang, "channel:auth", { cview: "tree" });
  return `
<section class="hero" id="top">
  <div class="hero-sky" aria-hidden="true" data-hero-parallax>
    <canvas class="sky-canvas" data-sky-canvas="morning"></canvas>
  </div>

  <div class="hero-copy t-blur-enter" data-enter="text">
    <p class="hero-kicker">${esc(c.hero.kicker)}</p>
    <h1 class="display-title hero-title">
      <span>${esc(c.hero.titleLine1)}</span>
      <em>${esc(c.hero.titleLine2)}</em>
    </h1>
    <p class="hero-sub">${esc(c.hero.sub)}</p>
    <div class="cta-row">
      <a class="btn btn-primary btn-lg" href="${MAC_DOWNLOAD}">${APPLE_ICON}<span>${esc(c.hero.primaryCta)}</span></a>
      <a class="btn btn-ghost btn-lg" href="https://github.com/${esc(c.githubRepo)}" target="_blank" rel="noopener">${GITHUB_ICON}<span>${esc(c.hero.sourceCta)}</span></a>
    </div>
  </div>

  <div class="hero-stage t-blur-enter" data-enter="stage">
    <div class="hero-window" data-scroll-lift>
      <iframe
        class="product-frame"
        title="Align"
        src="${heroDemo}"
        loading="eager"
      ></iframe>
    </div>
  </div>
</section>`;
}

function intro(tag: string, title: string, id: string): string {
  return `
    <div class="section-intro" data-reveal>
      <span class="eyebrow">${esc(tag)}</span>
      <h2 id="${id}" class="display-title section-heading">${esc(title)}</h2>
    </div>`;
}

function renderTiers(c: Copy): string {
  const t = c.tiers;
  return `
<section class="section tiers-section" id="tiers" aria-labelledby="tiers-heading">
  <div class="wrap">
    ${intro(t.tag, t.title, "tiers-heading")}
    <div data-reveal>${workTreeVisual(c.workTree)}</div>
    <ol class="tier-legend" data-reveal>
      ${t.items
        .map(
          (it, i) => `
      <li data-tier="${i}"><span class="tier-num mono">0${i + 1}</span><b>${esc(it.title)}</b><span>${esc(it.body)}</span></li>`,
        )
        .join("")}
    </ol>
  </div>
</section>`;
}

function renderWhy(c: Copy): string {
  const [a, b, d] = c.why.compareCols;
  return `
<section class="section why-section" id="why" aria-labelledby="why-heading">
  <div class="wrap">
    ${intro(c.why.tag, c.why.title, "why-heading")}
    <div class="why-grid">
      ${c.why.items
        .map(
          (it) => `
      <article class="why-card" data-reveal>
        <h3>${esc(it.title)}</h3>
        <p>${esc(it.body)}</p>
      </article>`,
        )
        .join("")}
    </div>
    <div class="compare" data-reveal>
      <table class="compare-table">
        <thead>
          <tr><th scope="col"></th><th scope="col" class="is-us">${esc(a)}</th><th scope="col">${esc(b)}</th><th scope="col">${esc(d)}</th></tr>
        </thead>
        <tbody>
          ${c.why.compare
            .map(
              (row) => `
          <tr>
            <th scope="row">${esc(row.label)}</th>
            <td class="is-us">${esc(row.cells[0])}</td>
            <td>${esc(row.cells[1])}</td>
            <td>${esc(row.cells[2])}</td>
          </tr>`,
            )
            .join("")}
        </tbody>
      </table>
      <p class="compare-note">${esc(c.why.compareNote)}</p>
    </div>
  </div>
</section>`;
}

function renderHow(item: Feature, c: Copy): string {
  switch (item.diagram) {
    case "context":
      return contextHow(c.how);
    case "board":
      return queueHow(c.how);
    case "plugins":
      return appHow(c.how);
    case "agents":
      return agentsHow(c.how);
  }
}

function renderFeatures(c: Copy): string {
  return `
<section class="section features-section" id="features" aria-labelledby="features-heading">
  <div class="wrap">
    ${intro(c.features.tag, c.features.title, "features-heading")}
    <div class="ft-grid">
      ${c.features.items
        .map(
          (item, i) => `
      <article class="ft" id="${esc(item.id)}" data-reveal>
        <div class="ft-stage">${renderHow(item, c)}</div>
        <div class="ft-caption">
          <span class="mono">0${i + 1}</span>
          <h3>${esc(item.title)}</h3>
          <p>${esc(item.body)}</p>
        </div>
      </article>`,
        )
        .join("")}
    </div>
  </div>
</section>`;
}

function renderBuiltin(c: Copy): string {
  const b = c.builtin;
  return `
<section class="section builtin-section" id="builtin" aria-labelledby="builtin-heading">
  <div class="wrap">
    ${intro(b.tag, b.title, "builtin-heading")}
    <div class="builtin-layout">
      <div data-reveal>${renderSkills(b.skills)}</div>
      <div class="builtin-mcp" data-reveal>${renderMcp(b.mcpLabel, b.mcpAgent, b.calls)}</div>
    </div>
  </div>
</section>`;
}

function renderIntegrations(c: Copy): string {
  const g = c.integrations;
  return `
<section class="section integrations-section" id="integrations" aria-labelledby="integrations-heading">
  <div class="wrap">
    ${intro(g.tag, g.title, "integrations-heading")}
    <ul class="int-grid" data-reveal>
      ${g.agents
        .map(
          (a) => `
      <li class="int-card">
        <span class="int-logo">${mark(a.id, a.name)}</span>
        <span class="int-name">${esc(a.name)}</span>
        <span class="int-proto mono">${esc(a.proto)}</span>
      </li>`,
        )
        .join("")}
    </ul>
    <div class="int-extras" data-reveal>
      ${g.extras.map((x) => `<div class="int-extra"><b>${esc(x.title)}</b><span>${esc(x.body)}</span></div>`).join("")}
    </div>
  </div>
</section>`;
}

function renderLocal(c: Copy): string {
  return `
<section class="section local-section" id="local" aria-labelledby="local-heading">
  <div class="wrap">
    ${intro(c.local.tag, c.local.title, "local-heading")}
    <div class="local-files" data-reveal>${renderFiles(c.dia)}</div>
    <div class="soft-card cmd-panel" data-reveal>
      <div class="cmd-meta">
        <span>${esc(c.local.cmdLabel)}</span>
        <span class="mono">Node 24 · pnpm 11 · Go</span>
      </div>
      <div class="cmd-box">
        <code class="mono" data-copy-text>${esc(c.local.cmd)}</code>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          data-copy-btn
          data-label-copy="${esc(c.local.copy)}"
          data-label-copied="${esc(c.local.copied)}"
        >${esc(c.local.copy)}</button>
      </div>
    </div>
  </div>
</section>`;
}

function renderFaq(c: Copy): string {
  return `
<section class="section faq-section" id="faq" aria-labelledby="faq-heading">
  <div class="wrap faq-layout">
    <div class="faq-head" data-reveal>
      <span class="eyebrow">${esc(c.faq.tag)}</span>
      <h2 id="faq-heading" class="display-title section-heading">${esc(c.faq.title)}</h2>
    </div>
    <div class="faq-list" data-reveal>
      ${c.faq.items
        .map(
          (it, idx) => `
      <details class="faq-item"${idx === 0 ? " open" : ""}>
        <summary><span>${esc(it.q)}</span><i aria-hidden="true"></i></summary>
        <p>${esc(it.a)}</p>
      </details>`,
        )
        .join("")}
    </div>
  </div>
</section>`;
}

function renderClosing(c: Copy): string {
  const ghHref = `https://github.com/${esc(c.githubRepo)}`;
  return `
<section class="closing-band">
  <div class="closing-sky" aria-hidden="true">
    <canvas class="sky-canvas" data-sky-canvas="dusk"></canvas>
  </div>
  <div class="wrap closing-inner" data-reveal>
    <h2 class="display-title closing-title">${esc(c.closing.title)}</h2>
    <div class="cta-row">
      <a class="btn btn-bright btn-lg" href="${MAC_DOWNLOAD}">${APPLE_ICON}<span>${esc(c.closing.primaryCta)}</span></a>
      <a class="btn btn-frosted btn-lg" href="${ghHref}" target="_blank" rel="noopener">${GITHUB_ICON}<span>${esc(c.closing.secondaryCta)}</span></a>
    </div>
  </div>
</section>`;
}

function renderFooter(c: Copy): string {
  return `
<footer class="site-footer">
  <div class="wrap footer-grid">
    <div class="footer-brand">
      <a class="brand" href="#top">
        <img src="./brand/align-mark.png" width="24" height="24" alt="" class="brand-logo" />
        <span>Align</span>
      </a>
      <p>${esc(c.footer.summary)}</p>
    </div>

    <div class="footer-cols">
      ${c.footer.cols
        .map(
          (col) => `
      <div class="footer-col">
        <h3>${esc(col.heading)}</h3>
        ${col.links
          .map(
            (l) =>
              `<a href="${esc(l.href)}"${l.href.startsWith("http") ? ' target="_blank" rel="noopener"' : ""}>${esc(l.label)}</a>`,
          )
          .join("")}
      </div>`,
        )
        .join("")}
    </div>
  </div>

  <div class="wrap footer-note">
    <p>${esc(c.footer.attribution)}</p>
  </div>
</footer>`;
}

export function renderPage(lang: Lang): string {
  const c = copy[lang];
  return [
    renderHeader(c),
    "<main>",
    renderHero(c),
    renderTiers(c),
    renderWhy(c),
    renderFeatures(c),
    renderIntegrations(c),
    renderBuiltin(c),
    renderLocal(c),
    renderFaq(c),
    renderClosing(c),
    "</main>",
    renderFooter(c),
  ].join("\n");
}
