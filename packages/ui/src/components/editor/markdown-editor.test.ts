import { Crepe } from "@milkdown/crepe";
import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";
import { Fragment, Schema, Slice } from "@milkdown/kit/prose/model";
import { createElement } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { MarkdownEditor } from "./markdown-editor.js";
import { imageInsertPos, STRINGIFY } from "./config.js";
import { joinFrontMatter, splitFrontMatter } from "./front-matter.js";

/*
 * The document goes to disk as Markdown, so the only thing worth asserting
 * about the editor is that the text survives the trip: parsed into a tree and
 * written back out, a file that is already in the shape we write reads back
 * byte for byte.
 */

const FIXTURE = `# 标题

Some *emphasis*, **strong**, ~~struck~~ and \`code\`.

- one
- two
  - nested

1. first
2. second

- [ ] todo
- [x] done

> a quote

| Col | Val |
| --- | --- |
| one | two |

\`\`\`ts
const x = 1;
\`\`\`

[link](./other.md) and ![alt](./img.png)

---

Last line.
`;

async function roundTrip(markdown: string): Promise<string> {
  const root = document.createElement("div");
  document.body.append(root);
  const crepe = new Crepe({ root, defaultValue: markdown });
  crepe.editor.config((ctx) => ctx.set(remarkStringifyOptionsCtx, STRINGIFY));
  await crepe.create();
  const out = crepe.getMarkdown();
  await crepe.destroy();
  root.remove();
  return out;
}

describe("the markdown round trip", () => {
  it("gives back CommonMark and GFM unchanged", async () => {
    expect(await roundTrip(FIXTURE)).toBe(FIXTURE);
  });

  it("keeps a file whole when it opens with front matter", async () => {
    const file = `---\ntitle: 决策\ntags: [auth]\n---\n\n${FIXTURE}`;
    const split = splitFrontMatter(file);
    expect(split.body).toBe(FIXTURE);
    expect(joinFrontMatter({ ...split, body: await roundTrip(split.body) })).toBe(file);
  });
});

it("keeps newer typing when an older local echo arrives, and accepts a later external revert", async () => {
  const changed = vi.fn<(value: string) => void>();
  const props = {
    path: "draft.md",
    value: "",
    quotes: [],
    onChange: changed,
    onSave: () => {},
    onSelect: () => {},
    onOpenFile: () => {},
  };
  const view = render(createElement(MarkdownEditor, props));
  const user = userEvent.setup();
  const editor = await screen.findByRole("textbox", { name: "编辑 draft.md" });
  await user.click(editor);
  await user.keyboard("图");
  const first = changed.mock.calls.at(-1)![0];
  await user.keyboard("片与原文一致");
  const latest = changed.mock.calls.at(-1)![0];
  view.rerender(createElement(MarkdownEditor, { ...props, value: first }));
  expect(editor.textContent).toBe("图片与原文一致");
  view.rerender(createElement(MarkdownEditor, { ...props, value: latest }));
  await user.keyboard("，继续");
  expect(editor.textContent).toBe("图片与原文一致，继续");
  view.rerender(createElement(MarkdownEditor, { ...props, value: changed.mock.calls.at(-1)![0] }));
  view.rerender(createElement(MarkdownEditor, { ...props, value: first }));
  expect(editor.textContent).toBe("图");
});

it("lays images pasted one after another out in the order they were pasted", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { group: "block", content: "text*" },
      "image-block": { group: "block", attrs: { src: {} } },
      text: {},
    },
  });
  const image = (src: string) => schema.nodes["image-block"]!.create({ src });
  let doc = schema.node("doc", null, [schema.node("paragraph", null, schema.text("看这两张"))]);
  const caret = doc.child(0).nodeSize - 1;
  for (const src of ["first.png", "second.png"]) {
    const at = imageInsertPos(doc, caret);
    doc = doc.replace(at, at, new Slice(Fragment.from(image(src)), 0, 0));
  }
  expect([1, 2].map((index) => doc.child(index).attrs.src)).toEqual(["first.png", "second.png"]);
  // Mid-sentence the uploader keeps its own position.
  expect(imageInsertPos(doc, 2)).toBe(2);
});
