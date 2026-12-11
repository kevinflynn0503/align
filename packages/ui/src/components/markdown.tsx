import { IconCheck, IconCopy, IconExternalLink, IconPhoto } from "@tabler/icons-react";
import {
  Fragment,
  isValidElement,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "../lib/cn.js";
import { highlight, type Token } from "../lib/code-highlight.js";
import { msg } from "../lib/i18n.js";
import { isMermaidLanguage } from "../lib/mermaid-render.js";

import { linkify, type RefLinks } from "./markdown-refs.js";
import { Mermaid } from "./mermaid.js";

export type { RefLinks } from "./markdown-refs.js";

/*
 * The one Markdown renderer: agent and human messages, the coordinator, the
 * node summary and the .md file preview all go through it. Nothing navigates
 * inside the app: an http(s) link opens in the system browser, a relative
 * link asks the caller to open that repo file, an anchor scrolls. Fenced code
 * keeps its own horizontal scroller so a long line can never widen the
 * layout, and a ```mermaid fence is drawn as a diagram.
 *
 * Every size, leading and margin is a `--prose-*` variable from styles.css,
 * the same ones the Milkdown editor reads, so a document looks the same
 * whether it is being read here or edited there.
 */

export interface MarkdownProps {
  content: string;
  /** Chat variant: tighter leading, smaller headings. */
  compact?: boolean;
  /**
   * Hold the text to the reading measure and centre it. Off by default: in a
   * drawer, a card or a chat bubble the container already decides the width.
   */
  measure?: boolean;
  /** Passages to wrap in `<mark>` (the file preview's annotations). */
  highlights?: readonly string[];
  /** The highlight being pointed at, drawn stronger. */
  activeHighlight?: string | null;
  /**
   * Called with the raw relative href (fragment and query stripped) when a
   * link points at a file in the repository. Without it such links are inert.
   */
  onOpenFile?: (path: string) => void;
  /** Makes task ids, `@names` and repo paths in the text clickable (32 §12.5). */
  refs?: RefLinks | undefined;
  readImage?: ((path: string) => Promise<string>) | undefined;
}

function ProjectMarkdownImage({
  path,
  alt,
  read,
}: {
  path: string;
  alt: string;
  read: (path: string) => Promise<string>;
}) {
  const [result, setResult] = useState<{ path: string; url?: string; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    void read(path).then(
      (url) => {
        if (live) setResult({ path, url });
      },
      (error: unknown) => {
        if (live)
          setResult({ path, error: error instanceof Error ? error.message : msg("图片读取失败") });
      },
    );
    return () => {
      live = false;
    };
  }, [path, read]);
  const current = result?.path === path ? result : null;
  return current?.url ? (
    <img
      src={current.url}
      alt={alt}
      loading="lazy"
      className="my-(--prose-para) max-w-full rounded-lg"
    />
  ) : (
    <span
      role={current?.error ? "alert" : "status"}
      className="my-(--prose-para) block text-xs text-text-3"
    >
      {current?.error ?? msg("加载图片…")}
    </span>
  );
}

function flatten(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flatten).join("");
  if (isValidElement(node)) return flatten((node.props as { children?: ReactNode }).children);
  return "";
}

/** A GitHub-style heading id: lower-cased, spaces to dashes, punctuation dropped, CJK kept. */
function slug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-");
}

const EXTERNAL = /^https?:\/\//i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const SERVABLE_IMAGE = /^(https?:|data:|blob:)/i;
const SHORT_CELL = 24;

/** The code of a fence, coloured with the shared `.tok-*` classes once its grammar has loaded. */
function HighlightedCode({ code, lang }: { code: string; lang: string }) {
  const [done, setDone] = useState<{ code: string; lang: string; lines: Token[][] } | null>(null);
  useEffect(() => {
    let live = true;
    void highlight(code, lang).then((lines) => {
      if (live && lines) setDone({ code, lang, lines });
    });
    return () => {
      live = false;
    };
  }, [code, lang]);
  const lines = done?.code === code && done.lang === lang ? done.lines : null;
  return (
    <pre className="prose-code overflow-x-auto px-3 py-2.5 font-mono text-text-1">
      <code>
        {lines
          ? lines.map((line, i) => (
              <Fragment key={i}>
                {i > 0 && "\n"}
                {line.map((t, j) =>
                  t.cls ? (
                    <span key={j} className={t.cls}>
                      {t.text}
                    </span>
                  ) : (
                    t.text
                  ),
                )}
              </Fragment>
            ))
          : code}
      </code>
    </pre>
  );
}

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);
  const [source, setSource] = useState(false);
  const diagram = isMermaidLanguage(lang);
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  return (
    <div className="my-(--prose-para) overflow-hidden rounded-xl border border-line-1 bg-block">
      <div className="flex h-8 items-center gap-1 border-b border-line-1 px-3 text-[11px] text-text-3">
        <span className="font-mono">{lang}</span>
        <span className="flex-1" />
        {diagram && (
          <button
            type="button"
            onClick={() => setSource((v) => !v)}
            className="inline-flex h-6 items-center rounded-md px-1.5 text-[11px] text-text-3 hover:bg-hover hover:text-text-1"
          >
            {source ? msg("预览") : msg("源码")}
          </button>
        )}
        {clipboard && (
          <button
            type="button"
            onClick={() =>
              void clipboard.writeText(code).then(
                () => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1400);
                },
                () => undefined,
              )
            }
            className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-text-3 hover:bg-hover hover:text-text-1"
          >
            {copied ? <IconCheck size={12} className="text-green" /> : <IconCopy size={12} />}
            {copied ? msg("已复制") : msg("复制")}
          </button>
        )}
      </div>
      {diagram && !source ? <Mermaid code={code} /> : <HighlightedCode code={code} lang={lang} />}
    </div>
  );
}

interface Latest {
  highlights: readonly string[];
  activeHighlight: string | null;
  onOpenFile: ((path: string) => void) | undefined;
  refs: RefLinks | undefined;
  readImage: ((path: string) => Promise<string>) | undefined;
}

/**
 * The element overrides, built once per Markdown instance. They read the
 * current props through `latest` at render time: a new component identity on
 * every render would make React unmount and remount every paragraph, code
 * block and link under the text on each update (a flash on send, a lost
 * selection while streaming, a reset "copied" state).
 */
function buildComponents(latest: { current: Latest }): Components {
  /** Wrap every annotated passage of a text run in `<mark>`, then link the references left in plain text. */
  const wrap = (children: ReactNode): ReactNode => {
    const { highlights, activeHighlight, refs } = latest.current;
    if (highlights.length === 0 && !refs) return children;
    const walk = (node: ReactNode, key: string): ReactNode => {
      if (Array.isArray(node)) return node.map((c, i) => walk(c, `${key}-${i}`));
      if (typeof node !== "string") return node;
      if (highlights.length === 0) return refs ? linkify(node, refs, key) : node;
      let parts: ReactNode[] = [node];
      for (const h of highlights) {
        parts = parts.flatMap((p) => {
          if (typeof p !== "string" || !p.includes(h)) return [p];
          const [first, ...rest] = p.split(h);
          const out: ReactNode[] = [first];
          rest.forEach((r, i) => {
            out.push(
              <mark
                key={`${key}-${h}-${i}`}
                className={cn(
                  "rounded-[3px] bg-tint-amber px-0.5 text-inherit transition-colors",
                  activeHighlight === h && "bg-amber/35",
                )}
              >
                {h}
              </mark>,
              r,
            );
          });
          return out;
        });
      }
      return refs
        ? parts.map((p, i) => (typeof p === "string" ? linkify(p, refs, `${key}-r${i}`) : p))
        : parts;
    };
    return walk(children, "h");
  };

  // the compact variant restates the variables, not the rules (see .prose-compact)
  const h = (level: 1 | 2 | 3) => cn("font-semibold break-words first:mt-0", `prose-h${level}`);
  const anchor = (id: string | undefined, children: ReactNode) => id ?? slug(flatten(children));
  const small = ({ children, id }: { children?: ReactNode; id?: string | undefined }) => (
    <h3 id={anchor(id, children)} className={h(3)}>
      {wrap(children)}
    </h3>
  );

  const follow = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    const { refs, onOpenFile } = latest.current;
    e.preventDefault();
    if (EXTERNAL.test(href)) window.open(href, "_blank", "noopener");
    else if (href.startsWith("#"))
      document
        .getElementById(decodeURIComponent(href.slice(1)))
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
    else if (href.startsWith("@")) {
      // an `@` reference link written from the `@` menu: `@#channel`, `@feedback:id`, …
      const open = refs?.resolve(href);
      if (open) open();
      else onOpenFile?.(href);
    } else if (!HAS_SCHEME.test(href)) onOpenFile?.(href.split(/[?#]/)[0] ?? href);
  };

  return {
    h1: ({ children, id }) => (
      <h1 id={anchor(id, children)} className={h(1)}>
        {wrap(children)}
      </h1>
    ),
    h2: ({ children, id, className }) =>
      // remark-gfm's footnote label arrives as a visually-hidden h2; draw it as a small caption instead
      className?.includes("sr-only") ? (
        <h2 id={id} className="mb-1 text-[11.5px] font-medium tracking-wide text-text-3 uppercase">
          {children}
        </h2>
      ) : (
        <h2 id={anchor(id, children)} className={h(2)}>
          {wrap(children)}
        </h2>
      ),
    h3: small,
    h4: small,
    h5: small,
    h6: small,
    p: ({ children }) => (
      <p className="my-(--prose-para) break-words first:mt-0">{wrap(children)}</p>
    ),
    ul: ({ children, className }) => (
      <ul
        className={cn(
          "my-(--prose-para) [li_&]:my-0",
          className?.includes("contains-task-list")
            ? "list-none pl-0 [li_&]:pl-(--prose-list-indent)"
            : "list-disc pl-(--prose-list-indent)",
        )}
      >
        {children}
      </ul>
    ),
    ol: ({ children, start }) => (
      <ol
        start={start}
        className="my-(--prose-para) list-decimal pl-(--prose-list-indent) [li_&]:my-0"
      >
        {children}
      </ol>
    ),
    li: ({ children, id }) => (
      <li id={id} className="my-(--prose-list-gap) break-words">
        {wrap(children)}
      </li>
    ),
    // a task-list box is a real, disabled checkbox so it reads as one to assistive tech
    input: ({ checked }) => (
      <span className="relative mr-1.5 inline-grid size-[13px] -translate-y-px place-items-center align-middle">
        <input
          type="checkbox"
          checked={Boolean(checked)}
          disabled
          readOnly
          className={cn(
            "size-full cursor-default appearance-none rounded-[3px] border",
            checked ? "border-purple bg-purple" : "border-line-2 bg-panel",
          )}
        />
        {checked && (
          <IconCheck size={9} stroke={3.5} className="pointer-events-none absolute text-panel" />
        )}
      </span>
    ),
    strong: ({ children }) => <strong className="font-semibold">{wrap(children)}</strong>,
    em: ({ children }) => <em className="italic">{wrap(children)}</em>,
    del: ({ children }) => <del className="text-text-3 line-through">{children}</del>,
    hr: () => <hr className="my-4 border-0 border-t border-line-1" />,
    // a blockquote's leading rule is the typographic convention for a quote, in
    // grey, on prose: it marks the author's words, not a selected row
    blockquote: ({ children }) => (
      // ui-rules-allow V7
      <blockquote className="my-(--prose-para) border-l-2 border-line-2 pl-3 text-text-2">
        {children}
      </blockquote>
    ),
    a: ({ children, href = "", id }) => (
      <a
        id={id}
        href={href}
        title={href}
        onClick={follow(href)}
        className="text-purple underline decoration-purple/40 underline-offset-2 [overflow-wrap:anywhere] hover:decoration-purple"
      >
        {wrap(children)}
        {EXTERNAL.test(href) && (
          <IconExternalLink size={11} className="ml-0.5 inline -translate-y-px opacity-70" />
        )}
      </a>
    ),
    img: ({ src, alt }) => {
      const { readImage } = latest.current;
      const url = typeof src === "string" ? src : "";
      if (readImage && !SERVABLE_IMAGE.test(url))
        return <ProjectMarkdownImage path={url} alt={alt ?? ""} read={readImage} />;
      if (SERVABLE_IMAGE.test(url))
        return (
          <img
            src={url}
            alt={alt ?? ""}
            loading="lazy"
            className="my-(--prose-para) max-w-full rounded-lg"
          />
        );
      // the Host reads text only, so a repo image cannot be served; name it instead
      return (
        <span className="my-(--prose-para) flex flex-col items-center gap-1 rounded-lg border border-dashed border-line-2 px-4 py-5 text-center">
          <IconPhoto size={18} className="text-text-4" />
          <span className="text-(length:--prose-small) text-text-2">{alt || msg("图片")}</span>
          <span className="font-mono text-[11.5px] text-text-3 [overflow-wrap:anywhere]">
            {url}
          </span>
          <span className="text-[11.5px] text-text-4">
            {msg("仓库里的图片暂时无法显示，Host 只提供文本读取。")}
          </span>
        </span>
      );
    },
    sup: ({ children }) => <sup className="ml-px text-[0.75em]">{children}</sup>,
    section: ({ children, className }) => (
      <section
        className={cn(
          className,
          "mt-6 border-t border-line-1 pt-3 text-(length:--prose-small) leading-[1.6] text-text-2",
        )}
      >
        {children}
      </section>
    ),
    code: ({ children }) => (
      <code className="rounded bg-block px-1 py-0.5 font-mono text-[0.9em] text-text-2 [overflow-wrap:anywhere]">
        {wrap(children)}
      </code>
    ),
    pre: ({ children }) => {
      const inner = Array.isArray(children) ? children.find(isValidElement) : children;
      const props = isValidElement(inner)
        ? (inner.props as { className?: string; children?: ReactNode })
        : {};
      const lang = /language-([\w#+.-]+)/.exec(props.className ?? "")?.[1] ?? "text";
      const code = flatten(props.children).replace(/\n+$/, "");
      return <CodeBlock lang={lang} code={code} />;
    },
    table: ({ children }) => (
      <div className="my-(--prose-para) max-w-full overflow-x-auto rounded-lg border border-line-1">
        <table className="w-full border-collapse text-(length:--prose-small)">{children}</table>
      </div>
    ),
    th: ({ children, style }) => (
      <th
        style={style}
        className="border-b border-r border-line-1 bg-block px-2.5 py-1.5 text-left align-top font-medium whitespace-nowrap text-text-2 last:border-r-0"
      >
        {wrap(children)}
      </th>
    ),
    // a short value stays on one line and the table scrolls; only prose-length cells wrap
    td: ({ children, style }) => (
      <td
        style={style}
        className={cn(
          "border-b border-r border-line-1 px-2.5 py-1.5 align-top break-words last:border-r-0 [tr:last-child_&]:border-b-0",
          flatten(children).length <= SHORT_CELL && "whitespace-nowrap",
        )}
      >
        {wrap(children)}
      </td>
    ),
  };
}

export function Markdown({
  content,
  compact = false,
  measure = false,
  highlights = [],
  activeHighlight = null,
  onOpenFile,
  refs,
  readImage,
}: MarkdownProps) {
  const latest = useRef<Latest>({ highlights, activeHighlight, onOpenFile, refs, readImage });
  latest.current = { highlights, activeHighlight, onOpenFile, refs, readImage };
  const [components] = useState(() => buildComponents(latest));
  return (
    <div
      className={cn(
        "prose min-w-0 break-words",
        compact ? "prose-compact" : "text-text-1",
        measure && "prose-measure",
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        remarkRehypeOptions={{
          footnoteLabel: msg("脚注"),
          footnoteBackLabel: msg("回到正文"),
        }}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
