# @align/site

Product website for Align: Vite, vanilla TypeScript, Tailwind v4, no framework.
From the repository root run `pnpm --filter @align/site dev` (builds the demo
and the showcase, then serves) or `build` / `preview` / `typecheck`.

| Path | What it holds |
| --- | --- |
| `src/copy.ts` | Every user-facing string, `zh` and `en`. The page defaults to Chinese and switches with `?lang=en` or the header toggle. |
| `src/page.ts` | The page, section by section, as HTML strings: hero, features, how, demo, open source, FAQ. |
| `src/styles.css` | The page's own tokens and layout. It shares no stylesheet with the product. |
| `src/effects.ts` | The hero's one-time entrance and the inline mobile navigation. Nothing here reacts to scrolling, locks the page, or opens a dialog. |
| `src/marks.ts` | Official CLI marks (simple-icons CC0 for Claude, Cursor, GitHub Copilot, Kimi, OpenCode; OpenAI from simple-icons 11.0; Kiro and Hermes from their own sites under `public/marks/`). |
| `showcase/` | The demo the page links to (`/showcase/`): the product workbench seeded into one scene per section, switched by `?scene=`, with `?lang=` and `?theme=`. |
| `demo/` | A bare frame of the same workbench, for looking at one screen on its own: `?nav=&view=&file=&theme=&lang=&lock=1` pick the place, `?empty`, `?stress` and `?tick=` pick the fixtures. |
| `build/runtime-assets.ts` | Vite plugin both builds use to place the canvas fonts and the icon-set notices beside their `index.html`. |
| `public/demo/`, `public/showcase/` | Built by `pnpm demo` and `pnpm showcase`; not committed. |
| `public/art/` | Original site/v2 landscape backgrounds; the three decorative spot illustrations were removed. |

`showcase/` and `demo/` both render `@align/ui` against `@align/mock`, the same
way `apps/desktop/src/renderer/main.tsx` renders it against the real Host and
`pnpm --filter @align/ui dev` renders it against the mock one. The site holds no
copy of either package: it used to keep frozen copies under `demo/ui` and
`demo/mock`, they drifted away from the product, and every product picture on
the page became a picture of something the product no longer was
(`.work/modules/site.md` §5). Tune the demo by changing the query parameters or
the fixtures in `packages/mock`, never by forking the UI here.

The product pictures on the page are stills captured from that demo
(`public/workbench-preview-*.png`, with their source recorded in
`public/workbench-preview-source.json`) and every one of them links through to
the running demo. Motion is fade-only and every animation respects
`prefers-reduced-motion`.

The current design starts from `site/v2` revision
`3e47225f330a9e2e9be2dd432286a5a6f95e7451`. Its background and original
simulated demo are retained. The landing page has one focused hero and one demo
region. The reference prompt informed composition and navigation, not the
video's brand, external assets, or unverified marketing claims. The demo uses
simulated execution and does not represent every capability of the current
product.

