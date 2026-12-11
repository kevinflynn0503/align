import { syntaxHighlighting } from "@codemirror/language";
import { classHighlighter } from "@lezer/highlight";
import { Crepe, type CrepeConfig } from "@milkdown/crepe";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";

import { CODE_LANGUAGES } from "../../lib/code-highlight.js";
import { msg } from "../../lib/i18n.js";

import { renderDiagram } from "./diagram.js";

/*
 * How the Markdown surface is set up: which Crepe features are on, what the
 * menus say, and — the part that decides what lands on disk — how the document
 * is written back out.
 */

/**
 * remark-stringify, pinned to the shape the repository's own Markdown already
 * has: `-` bullets, `*emphasis*`, `**strong**`, fenced code, `---` rules. A
 * document only passes through this when someone edits it, so a file that was
 * written another way is left alone until it is touched.
 */
export const STRINGIFY = {
  bullet: "-",
  emphasis: "*",
  strong: "*",
  fence: "`",
  fences: true,
  rule: "-",
  listItemIndent: "one",
  resourceLink: false,
  tightDefinitions: true,
} as const;

/**
 * Where a pasted or dropped image lands. Left to itself the uploader inserts at
 * the caret and leaves the caret in front of what it inserted, so several
 * screenshots pasted one after another come out in reverse. When the caret is
 * at the end of a top-level text block (or in an empty one), the image goes
 * after that block and after the images already pasted there, so they read in
 * the order they were pasted and the caret stays where the person is typing.
 * Anywhere else — mid-sentence, inside a list — the uploader's own position stands.
 */
export function imageInsertPos(doc: ProseNode, pos: number): number {
  const $pos = doc.resolve(pos);
  if (
    $pos.depth !== 1 ||
    !$pos.parent.isTextblock ||
    $pos.parentOffset !== $pos.parent.content.size
  )
    return pos;
  let at = $pos.after(1);
  for (let index = $pos.index(0) + 1; index < doc.childCount; index += 1) {
    const next = doc.child(index);
    if (next.type.name !== "image-block") break;
    at += next.nodeSize;
  }
  return at;
}

/** No AI, no LaTeX, no top bar: three surfaces this product does not have. */
export const FEATURES: NonNullable<CrepeConfig["features"]> = {
  [Crepe.Feature.AI]: false,
  [Crepe.Feature.Latex]: false,
  [Crepe.Feature.TopBar]: false,
};

/**
 * The words in the block menu, the toolbar and the link tooltip. Crepe ships
 * English; the product is Chinese, and `advancedGroup.math` is dropped because
 * the LaTeX feature is off.
 */
export function featureConfigs(images?: {
  onUpload?: (file: File) => Promise<string>;
  readImage?: (path: string) => Promise<string>;
}): NonNullable<CrepeConfig["featureConfigs"]> {
  return {
    [Crepe.Feature.Placeholder]: { text: msg("写点什么，或按 / 选择块"), mode: "block" },
    [Crepe.Feature.LinkTooltip]: {
      inputPlaceholder: msg("粘贴链接，或写相对路径"),
      editButton: msg("编辑"),
      removeButton: msg("移除"),
      confirmButton: msg("确定"),
    },
    // Keep a file path in Markdown while the Host serves verified image bytes to the editor.
    [Crepe.Feature.ImageBlock]: {
      onUpload: images?.onUpload ?? (async () => ""),
      ...(images?.readImage ? { proxyDomURL: images.readImage } : {}),
    },
    [Crepe.Feature.CodeMirror]: {
      // CodeMirror's grammars, so a fenced block is coloured like the read-only renderer's
      languages: CODE_LANGUAGES,
      extensions: [syntaxHighlighting(classHighlighter)],
      // a diagram opens as the picture; the toggle swaps it for the source
      renderPreview: renderDiagram,
      previewOnlyByDefault: true,
      previewLabel: msg("图示"),
      previewLoading: msg("正在绘制图表…"),
      // Crepe builds the toggle from these two; a `previewToggleButton` is ignored
      previewToggleText: (previewOnly: boolean) => (previewOnly ? msg("源码") : msg("预览")),
      copyText: msg("复制"),
      searchPlaceholder: msg("搜索语言"),
      noResultText: msg("没有匹配的语言"),
    },
    [Crepe.Feature.Toolbar]: {
      boldLabel: msg("加粗"),
      italicLabel: msg("斜体"),
      strikethroughLabel: msg("删除线"),
      codeLabel: msg("行内代码"),
      linkLabel: msg("链接"),
    },
    [Crepe.Feature.BlockEdit]: {
      blockHandle: { getOffset: () => 4 },
      textGroup: {
        label: msg("文本"),
        text: { label: msg("正文") },
        h1: { label: msg("一级标题") },
        h2: { label: msg("二级标题") },
        h3: { label: msg("三级标题") },
        h4: { label: msg("四级标题") },
        h5: null,
        h6: null,
        quote: { label: msg("引用") },
        divider: { label: msg("分割线") },
      },
      listGroup: {
        label: msg("列表"),
        bulletList: { label: msg("无序列表") },
        orderedList: { label: msg("有序列表") },
        taskList: { label: msg("任务列表") },
      },
      advancedGroup: {
        label: msg("更多"),
        image: { label: msg("图片") },
        codeBlock: { label: msg("代码块") },
        table: { label: msg("表格") },
        math: null,
      },
    },
  };
}
