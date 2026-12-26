# Third-party source

This directory is empty by default. Dependencies installed from package
registries do not belong here.

An audited upstream source slice must satisfy the current
[source-admission rules](../AGENTS.md#clean-sheet-rule):
fixed origin, tag/commit, checksums, original license/notice, modification
record, tests, and release attribution.

## Records

Upstream material that is reused outside the normal `import` of a locked
dependency is recorded below, even when the bytes live elsewhere in the tree.

### `@excalidraw/excalidraw` 0.18.1 — self-hosted fonts

- Use: the free canvas (`packages/ui/src/screens/canvas/free/`), per
  `.work/project/interaction.md` §7.4.
- Dependency: `@excalidraw/excalidraw` `0.18.1`, declared in
  `packages/ui/package.json` through the `pnpm-workspace.yaml` catalog and
  locked in `pnpm-lock.yaml`
  (`sha512-6i5Gt7IDTOH//qa0Z315Ly5iVRhjWpu2whrlQFqkuwrkKUWgRsMk0P5qdE7bpyDpai7jeLeWYkyj1eVAfni1lw==`).
- Origin: <https://www.npmjs.com/package/@excalidraw/excalidraw>, built from
  <https://github.com/excalidraw/excalidraw> (`packages/excalidraw`, tag
  `v0.18.1`, commit `a2ec2889babf7d2295469c6d90ebe77fae57df84`). License: MIT
  (the package's `license` field; copyright Excalidraw). The React component
  itself is imported normally and is not copied.
- Copied files: the whole `dist/prod/fonts/` directory of the installed
  package, verbatim, to `packages/ui/public/excalidraw/fonts/` — 234 `.woff2`
  files in nine families (Assistant, Cascadia, ComicShanns, Excalifont,
  Liberation, Lilita, Nunito, Virgil, Xiaolai), about 13 MB. Checksum of the
  copy: `sha256` over the sorted per-file `sha256` list =
  `34f3e89f2946d1914ca096d4ffdcd520c7eb53f6ced7d7d8b9e527cc095fc5ef`; a
  `diff -rq` against the installed package shows no difference.
- Why: Excalidraw fetches the fonts a drawing uses at runtime from
  `window.EXCALIDRAW_ASSET_PATH`, falling back to its CDN (esm.sh). Serving
  them from our own origin keeps the canvas rendering offline and inside the
  desktop app, whose content-security policy allows no CDN.
- Wiring: `packages/ui/src/screens/canvas/free/assets.ts` sets
  `window.EXCALIDRAW_ASSET_PATH` to `<document.baseURI>/excalidraw/` before
  Excalidraw is imported; `packages/ui/vite.config.ts` serves
  `packages/ui/public/` as the dev server's public directory and
  `apps/desktop/electron.vite.config.ts` copies it next to the renderer's
  `index.html`.
- Modifications: none to the files. Paths are relocated one directory down
  (`excalidraw/`) so they cannot collide with other static assets.
- Font licenses: the families are redistributed exactly as upstream bundles
  them in the MIT-licensed package. Assistant, Cascadia Code, Liberation
  Sans, Lilita One, Nunito and Xiaolai are published under the SIL Open Font
  License 1.1; Comic Shanns under MIT; Virgil and Excalifont are Excalidraw's
  own hand-drawn faces shipped with the package. Confirm the per-family
  notices against upstream before a public release that bundles them.
- Refresh: when the catalog version changes, re-copy `dist/prod/fonts/`
  (`rm -rf packages/ui/public/excalidraw/fonts && cp -R
  packages/ui/node_modules/@excalidraw/excalidraw/dist/prod/fonts
  packages/ui/public/excalidraw/fonts`) and update the checksum here.
- Recorded: 2026-09-08, free-canvas workstream.

### CLI product marks — Lobe Icons and GitHub Octicons

- Use: runtime selection, Agent badges, session headers, runtime settings and UI component preview.
- [Lobe Icons source and official identity checks](./lobe-icons/a94750e3f5f8fc33757b839d85030e742284e43a/ORIGIN.md): pinned community-distributed MIT monochrome glyphs, cross-checked with current primary product assets.
- [GitHub Octicons source](./octicons/9dc9906e43e131f4b5a65817d2432fa587055003/ORIGIN.md): GitHub-owned MIT Copilot mark.
- Original paths, exact URLs, source and derived SHA-256 hashes, modification records and retained licenses accompany both slices. Full notices are included in `packages/ui/src/components/cli-mark-paths.ts` and the renderer public third-party notices.
- Unknown runtime families receive a generic terminal icon, never another vendor’s mark.

### Multica execution and attributed derivations

- [Unmodified server module and complete license](./multica/62f74502cde24882c5cced6ee8d96310112c1274/README.md), pinned by [`multica/source.json`](./multica/source.json) (the only Multica pin).
- Release v0.17.4. Built as `align-runtime` by `apps/desktop/scripts/build-align-runtime.mjs` from a staged copy with the build-time patch set in [`multica/PATCHES.md`](./multica/PATCHES.md), and run by the Host as its server; the vendored files are never changed (`ORIGIN.json` holds the per-file hashes, `CHANGES.md` records no changes; proprietary `server/ee` is excluded).
- Align source files written against upstream commit `00e24a8` are listed in [`multica/DERIVED.md`](./multica/DERIVED.md) and stay under the Multica License.
- Full LICENSE, NOTICE and per-file hashes ship with the package under `licenses/multica-daemon/`.

### DeepSeek Harness microkernel and sandbox derivations

- [Fixed MIT source slice and checksums](./dsh/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/README.md).
- Derived into `@align/plugin-kernel` (`packages/plugin-kernel/`) for personal app lifecycle management, 200ms HMR, runtime API catalog inspection, and `window.alignApp` sandbox message gating.

### Site-only assets without a full origin record (open items)

Recorded 2026-12-07 during the open-source readiness audit. These files ship only with the product
site (`apps/site/public/`). Their provenance is stated in code comments but has not been verified
against a pinned upstream; complete or replace them before a public release.

| File | SHA-256 | Stated origin | Open item |
| --- | --- | --- | --- |
| `apps/site/public/marks/kiro.svg` | `774cbc1c7ecec8c935a6091595583d7a92fc8289d6f1db3f071c0f50c61c369f` | kiro.dev `icon.svg` (per `apps/site/src/marks.ts`) | Third-party trademark; record exact URL and fetch date, confirm nominative use is acceptable to the owner |
| `apps/site/public/marks/hermes.png` | `5fbced606189c9bfc2925a16f8903333041cabbf1f8699fe9fe9b3e24504048f` | hermes-agent.nousresearch.com icon (per `apps/site/src/marks.ts`) | Same as above |
| `apps/site/public/art/hero.jpg` | `3f7d5f71713039216bc6518a99da30d3c060030ac817fe5942818392c1981198` | Not recorded (added in commit `51e65807` as "painted landscapes") | Record the generator/author and terms; 1536×1024 suggests an image-generation tool |
| `apps/site/public/art/field.jpg` | `e24bbe7825e3f90ac6d91b575f1e48a958e39ef4fc8f4a86354dc4550bda3547` | Not recorded | Same as above |
| `apps/site/public/art/dusk.jpg` | `c2c479ab1be9d018497bf406092751da908b2da346b4d0972d72896ad4fdf11c` | Not recorded | Same as above |

Simple-icons paths embedded in `apps/site/src/marks.ts` are CC0; the avatars in
`apps/site/public/avatars/` are DiceBear "Notionists" (Zoish, CC0) as their embedded metadata states.
