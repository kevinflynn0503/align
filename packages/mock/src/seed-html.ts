/*
 * Shared shape and page template for the demo project's registered
 * documents. The documents themselves live in `seed-docs/`: an account-centre
 * project's PRD, architecture, designs, reports and channel standards, each in
 * Chinese and English.
 */

export type Lang = "zh" | "en";
export type Bi = Readonly<Record<Lang, string>>;

/** Shared document stylesheet. Usable classes: .meta .lead .flow .box .arrow .tag .bar .callout .grid2 .kpi table ul. */
export const DOC_STYLE = `
  :root { color-scheme: light; }
  body { margin: 0; font: 14px/1.7 -apple-system, "PingFang SC", "Segoe UI", sans-serif; color: #2b2c30; background: #fff; }
  main { max-width: 760px; margin: 0 auto; padding: 36px 32px 56px; }
  .meta { font-size: 12px; color: #8a8c91; margin-bottom: 6px; letter-spacing: .02em; }
  h1 { margin: 0 0 8px; font-size: 24px; }
  .lead { margin: 0 0 28px; color: #5b5d62; }
  h2 { margin: 28px 0 10px; font-size: 16px; }
  p, li { color: #3c3e43; }
  ul { padding-left: 20px; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 13px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #ececef; }
  th { color: #8a8c91; font-weight: 500; }
  .flow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 10px 0; }
  .box { padding: 8px 12px; border: 1px solid #dcdde3; border-radius: 8px; background: #fafafb; font-size: 13px; }
  .arrow { color: #a0a2a8; }
  .tag { display: inline-block; padding: 1px 8px; border-radius: 6px; font-size: 12px; background: #eeedfb; color: #5560d6; }
  .bar { height: 8px; border-radius: 4px; background: #6d7ff5; }
  .callout { margin: 16px 0; padding: 12px 14px; border-radius: 10px; background: #f4f5f7; font-size: 13px; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 10px 0; }
  .kpi { padding: 12px 14px; border: 1px solid #ececef; border-radius: 10px; }
  .kpi b { display: block; font-size: 20px; }
  .kpi span { font-size: 12px; color: #8a8c91; }
  code { font: 12.5px ui-monospace, Menlo, monospace; background: #f4f5f7; padding: 1px 5px; border-radius: 4px; }
  pre { background: #f4f5f7; padding: 12px 14px; border-radius: 10px; overflow-x: auto; font-size: 12.5px; }
`;

/** A complete HTML document page with the shared stylesheet; \`body\` is free HTML. */
export const docPage = (lang: Lang, meta: string, title: string, lead: string, body: string) =>
  `<!doctype html>
<html lang="${lang === "zh" ? "zh-CN" : "en"}">
<head><meta charset="utf-8" /><title>${title}</title><style>${DOC_STYLE}</style></head>
<body><main>
<div class="meta">${meta}</div>
<h1>${title}</h1>
<p class="lead">${lead}</p>
${body}
</main></body>
</html>
`;

export interface SeedDocument {
  readonly path: string;
  /** The area (node) this document is registered on. */
  readonly area: string;
  readonly title: Bi;
  readonly content: Bi;
  readonly verifiedAt?: string;
}
