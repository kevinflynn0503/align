#!/usr/bin/env python3
"""Generate a read-only feedback view from .work/feedback/index.json.

Usage: python3 render_feedback.py [project_root]
The JSON collection remains the only editable source.

The words this page shows for a submission's origin and for its 核对 state are
not written here: they come from the feedback view of the project's own
`definition.yaml` (`views.<id>.origins` / `triage_states`), which is the same
declaration the screen reads. Needs Python 3 and PyYAML, like its sibling
`validate_project.py`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import sys
from urllib.parse import quote

try:
    import yaml
except ImportError:
    raise SystemExit("需要 Python 3 和 PyYAML 才能生成反馈预览。")


IMAGE_TYPES = {
    "image/png", "image/jpeg", "image/webp", "image/gif",
    "image/avif", "image/bmp",
}


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def indexed(values: object, name: str) -> dict[str, dict]:
    require(isinstance(values, list), f"{name} 必须为数组")
    result: dict[str, dict] = {}
    for value in values:
        require(isinstance(value, dict), f"{name} 包含非对象条目")
        key = value.get("id")
        require(isinstance(key, str) and bool(key.strip()), f"{name} 条目缺少 id")
        require(key not in result, f"{name} 的 id 重复：{key}")
        result[key] = value
    return result


def asset_url(asset: dict, root: Path, output: Path) -> str:
    raw = asset.get("path")
    require(isinstance(raw, str) and bool(raw), f"资源 {asset['id']} 缺少 path")
    require("\\" not in raw and not any(ord(c) < 32 for c in raw), "资源路径包含非法字符")
    path = PurePosixPath(raw)
    require(not path.is_absolute() and ".." not in path.parts, f"资源必须使用仓库相对路径：{raw}")
    resolved = (root / raw).resolve(strict=True)
    require(resolved.is_relative_to(root), f"资源越出项目范围：{raw}")
    require(resolved.is_file(), f"资源不是文件：{raw}")
    require(asset.get("mime_type") in IMAGE_TYPES, f"资源图片类型不支持：{asset.get('mime_type')}")
    digest = asset.get("sha256")
    require(isinstance(digest, str) and len(digest) == 64, f"资源缺少 SHA-256：{raw}")
    require(hashlib.sha256(resolved.read_bytes()).hexdigest() == digest.lower(), f"资源摘要不匹配：{raw}")
    relative = Path(os.path.relpath(resolved, output.parent)).as_posix()
    return quote(relative, safe="/")


def load_collection(source: Path, root: Path, output: Path) -> dict:
    data = json.loads(source.read_text(encoding="utf-8"))
    require(isinstance(data, dict), "反馈集合必须为对象")
    require(data.get("schema", data.get("format")) == "align-feedback/v1", "反馈集合版本须为 align-feedback/v1")
    assets = indexed(data.get("assets"), "assets")
    sources = indexed(data.get("sources"), "sources")
    items = indexed(data.get("items"), "items")
    for asset in assets.values():
        asset["view_url"] = asset_url(asset, root, output)
    for source_id, origin in sources.items():
        require(origin.get("kind") in {"message", "image"}, f"来源类型无效：{source_id}")
        if "text" in origin:
            require(isinstance(origin["text"], str), f"来源原文必须为文字：{source_id}")
        if origin.get("asset_id"):
            require(origin["asset_id"] in assets, f"来源引用的资源不存在：{source_id}")
    for item_id, item in items.items():
        require(isinstance(item.get("title"), str), f"反馈缺少标题：{item_id}")
        require(item.get("source_id") in sources, f"反馈引用的来源不存在：{item_id}")
        content = item.get("content")
        require(isinstance(content, list) and bool(content), f"反馈缺少正文：{item_id}")
        for block in content:
            require(isinstance(block, dict), f"反馈正文包含非对象条目：{item_id}")
            if block.get("type") == "text":
                require(isinstance(block.get("text"), str), f"反馈文字格式不正确：{item_id}")
                require("speaker" not in block or isinstance(block["speaker"], str), f"发言人格式不正确：{item_id}")
            elif block.get("type") == "image":
                require(block.get("asset_id") in assets, f"反馈引用的图片不存在：{item_id}")
            else:
                raise ValueError(f"反馈正文类型不支持：{item_id}")
        require(isinstance(item.get("metadata", {}), dict), f"反馈属性必须为对象：{item_id}")
    return {"schema": "align-feedback/v1", "assets": list(assets.values()),
            "sources": list(sources.values()), "items": list(items.values())}


def declared_vocabulary(root: Path) -> dict:
    """
    The feedback view's declared origins and 核对 words, from the definition
    `.work/project.yaml` points at. A project that declares neither gets empty
    lists, and the page then shows the original values as the file records them —
    it never falls back to a second copy of the words.
    """
    empty = {"origins": [], "triage": {}}
    try:
        project = yaml.safe_load((root / ".work/project.yaml").read_text(encoding="utf-8"))
        name = project.get("definition") if isinstance(project, dict) else None
        if not isinstance(name, str) or not name or "/" in name or "\\" in name:
            return empty
        definition = yaml.safe_load((root / ".work" / name).read_text(encoding="utf-8"))
    except (OSError, ValueError, yaml.YAMLError):
        return empty
    views = definition.get("views") if isinstance(definition, dict) else None
    if not isinstance(views, dict):
        return empty
    view = next(
        (
            value
            for value in views.values()
            if isinstance(value, dict) and "feedback" in (value.get("kinds") or [])
        ),
        None,
    )
    if view is None:
        return empty
    origins = []
    for entry in view.get("origins") or []:
        if not isinstance(entry, dict):
            continue
        key, label = entry.get("key"), entry.get("label")
        if not isinstance(key, str) or not key or not isinstance(label, str) or not label:
            continue
        match = [word for word in (entry.get("match") or []) if isinstance(word, str) and word]
        origins.append({"key": key, "label": label, "match": match})
    triage = {
        entry["key"]: entry["label"]
        for entry in view.get("triage_states") or []
        if isinstance(entry, dict)
        and isinstance(entry.get("key"), str)
        and isinstance(entry.get("label"), str)
        and entry["key"]
        and entry["label"]
    }
    return {"origins": origins, "triage": triage}


def safe_json(data: dict) -> str:
    """Keep JSON inside its script element, even for hostile original text."""
    return (json.dumps(data, ensure_ascii=False, separators=(",", ":"))
            .replace("&", "\\u0026").replace("<", "\\u003c").replace(">", "\\u003e")
            .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))


HTML = r'''<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'">
  <title>反馈资料预览</title>
  <style>
    :root{--page:#f8f8fa;--paper:#fff;--text:#28252f;--muted:#797480;--line:#e6e3eb;--soft:#f5f3f8;--purple:#7050b8;--tint:#f0eafa}
    *{box-sizing:border-box}
    body{margin:0;background:var(--page);color:var(--text);font:14px/1.75 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
    button,input{font:inherit}
    button,a,input{touch-action:manipulation}
    button{cursor:pointer}
    button:focus-visible,input:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--purple);outline-offset:3px}
    main{max-width:1160px;margin:auto;padding:38px 28px 24px}
    .eyebrow{display:flex;align-items:center;gap:8px;color:var(--purple);font-size:11px;font-weight:600;letter-spacing:.05em}
    .dot{width:6px;height:6px;border-radius:50%;background:var(--purple)}
    h1{font-size:32px;font-weight:650;letter-spacing:-.035em;line-height:1.35;margin:9px 0 9px}
    .intro{margin:0;color:var(--muted);font-size:13px}
    .toolbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:25px 0 12px}
    .search{flex:1;min-width:200px;background:var(--paper);border:1px solid var(--line);border-radius:10px;display:flex;align-items:center;gap:9px;padding:0 12px}
    .search span{color:var(--muted);font-size:17px}
    .search input{height:42px;min-width:0;width:100%;border:0;background:transparent;color:var(--text);font-size:13px;outline:none}
    .search:focus-within{outline:2px solid var(--purple);outline-offset:2px}
    .search input::placeholder{color:var(--muted)}
    .filters{display:flex;gap:3px;border:1px solid var(--line);border-radius:10px;padding:4px;background:var(--paper)}
    .filter{padding:5px 12px;border:0;border-radius:6px;background:transparent;color:var(--muted);font-size:12px;white-space:nowrap}
    .filter[aria-pressed="true"]{background:var(--tint);color:var(--purple)}
    .filter:hover{color:var(--purple)}
    .count{color:var(--muted);font-size:11px;margin:0 0 18px;min-height:20px}
    .cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:16px}
    .card{background:var(--paper);border:1px solid var(--line);border-radius:13px;overflow:hidden;min-width:0}
    .card-head{padding:17px 20px 12px;display:flex;align-items:flex-start;gap:10px}
    .card-title{font-size:15px;font-weight:600;line-height:1.5;margin:0;flex:1;min-width:0;overflow-wrap:anywhere}
    .chips{display:flex;align-items:center;justify-content:flex-end;gap:5px;flex-wrap:wrap;max-width:45%}
    .chip{display:inline-block;flex-shrink:0;white-space:nowrap;color:var(--muted);background:var(--soft);border-radius:5px;padding:1px 7px;font-size:10px;line-height:1.8}
    .chip.type{background:var(--tint);color:var(--purple)}
    .body{padding:0 20px 17px}
    .quote{margin:0 0 13px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.9}
    .quote:last-child{margin-bottom:0}
    .speaker{font-size:11px;color:var(--muted);margin:0 0 3px}
    .image-link{display:block;background:var(--soft);border:1px solid var(--line);border-radius:8px;overflow:hidden;margin:0 0 12px;text-decoration:none}
    .image-link:last-child{margin-bottom:0}
    .image-link img{display:block;width:100%;height:auto;max-height:440px;object-fit:contain}
    .image-hint{display:block;padding:6px 10px;color:var(--muted);font-size:10px;text-align:right;border-top:1px solid var(--line)}
    .image-error{padding:20px;color:var(--muted);font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}
    details{border-top:1px solid var(--line);font-size:11px}
    summary{cursor:pointer;color:var(--muted);padding:9px 20px;user-select:none}
    summary:hover{color:var(--purple)}
    .detail-body{padding:0 20px 15px;color:var(--muted);overflow-wrap:anywhere}
    .properties{display:grid;grid-template-columns:90px minmax(0,1fr);gap:6px 10px;margin:0}
    .properties dt{margin:0;color:var(--muted)}
    .properties dd{margin:0;min-width:0;color:var(--text);white-space:pre-wrap;overflow-wrap:anywhere}
    .properties .properties{grid-template-columns:78px minmax(0,1fr)}
    .value-list{margin:0;padding-left:16px}
    .source-text{margin:13px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font-family:inherit;font-size:11px;line-height:1.8;color:var(--text)}
    .nested-detail{border:1px solid var(--line);border-radius:7px;margin-top:12px}
    .nested-detail summary{padding:7px 10px}
    .nested-detail .detail-body{padding:0 10px 12px}
    .empty{border:1px dashed var(--line);border-radius:12px;padding:45px 20px;text-align:center;color:var(--muted);font-size:13px;background:var(--paper)}
    footer{font-size:11px;color:var(--muted);padding-top:22px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
    footer a{color:var(--purple);text-decoration:none}
    .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
    @media(max-width:760px){main{padding:26px 17px 20px}.cards{grid-template-columns:1fr;gap:13px}h1{font-size:28px}.toolbar{gap:9px}.search{flex-basis:100%}.filter{padding:5px 15px}.card-head{padding:16px 17px 11px}.body{padding:0 17px 16px}summary{padding:9px 17px}.detail-body{padding:0 17px 14px}.image-link img{max-height:480px}}
    @media(max-width:420px){.card-head{display:block}.chips{max-width:none;justify-content:flex-start;margin-top:8px}.properties{grid-template-columns:76px minmax(0,1fr)}.properties .properties{grid-template-columns:1fr;gap:2px}.properties .properties dd{margin-bottom:5px}}
  </style>
</head>
<body>
  <main>
    <header>
      <div class="eyebrow"><span class="dot" aria-hidden="true"></span>项目资料 · 只读预览</div>
      <h1>反馈资料预览</h1>
      <p class="intro">查看原话和图片，展开来源与整理记录。</p>
    </header>
    <div class="toolbar">
      <label class="search"><span aria-hidden="true">⌕</span><span class="sr-only">搜索反馈</span><input id="search" type="search" placeholder="搜索原话、标题或发言人" autocomplete="off"></label>
      <div class="filters" role="group" aria-label="筛选内容类型">
        <button type="button" class="filter" data-filter="all" aria-pressed="true">全部</button>
        <button type="button" class="filter" data-filter="text" aria-pressed="false">文字</button>
        <button type="button" class="filter" data-filter="image" aria-pressed="false">图片</button>
      </div>
    </div>
    <p id="count" class="count" role="status" aria-live="polite"></p>
    <div id="cards" class="cards"></div>
    <div id="empty" class="empty" hidden>没有匹配的反馈。可以调整关键词或内容筛选。</div>
    <noscript><p class="empty">此预览需要启用 JavaScript。原始资料仍保存在同目录 index.json。</p></noscript>
    <footer><span>此页由反馈集合生成，内容维护在 <a href="index.json">index.json</a>。</span><span id="collection-count"></span></footer>
  </main>
  <script id="feedback-data" type="application/json">__FEEDBACK_DATA__</script>
  <script id="feedback-vocabulary" type="application/json">__FEEDBACK_VOCABULARY__</script>
  <script>
    'use strict';
    const collection = JSON.parse(document.getElementById('feedback-data').textContent);
    // The project's declaration, not this page's: origins in order, 核对 words by key.
    const vocabulary = JSON.parse(document.getElementById('feedback-vocabulary').textContent);
    const assets = new Map(collection.assets.map(asset => [asset.id, asset]));
    const sources = new Map(collection.sources.map(source => [source.id, source]));
    const list = document.getElementById('cards');
    const search = document.getElementById('search');
    let activeFilter = 'all';
    const labels = {
      id:'记录 ID', owner:'维护范围', kind:'类型', state:'资料状态', source_id:'来源 ID',
      origin:'原始出处', source:'来源', source_type:'来源类型', source_kind:'来源类型',
      role:'消息角色', conversation_id:'会话 ID', line:'原始行号', line_number:'原始行号',
      path:'路径', export_path:'导出路径', retained_path:'保留原文', retained_text:'保留原文',
      author_provenance:'作者来源性质', image_clue:'图像线索', attachment_ids:'关联附件',
      asset_id:'图片资源', summary:'整理说明', summary_author:'整理者',
      pending_questions:'待核对问题', questions:'待核对问题', review_note:'核对备注',
      status:'核对状态', applicability:'当前适用性', current_validity:'当前适用性',
      note:'备注', notes:'备注', reason:'原因', date:'日期', captured_at:'记录时间',
      timestamp:'时间', title:'标题', speaker:'发言人', speakers:'发言人',
      original_filename:'原始文件名', mime_type:'文件类型', sha256:'文件摘要',
      image_placeholder_count:'图片占位数', description:'说明', provenance:'来源说明',
      confidence:'核对程度', evidence:'依据', reviewed_at:'核对时间',
      verification:'核验', findings:'整理发现', cautions:'待注意事项',
      original_path:'原始路径', author_note:'作者来源说明', image_placeholders:'图片占位数',
      workspace_id:'原工作区 ID', speakers_note:'发言人说明', method:'转写方式',
      excerpt_count:'摘录段数', boundary:'转写范围', session_id:'会话 ID', message_id:'消息 ID'
    };
    /*
     * Context state, message role, source type, applicability and how an image was
     * read. The 核对 states are NOT here — a state had three words in this table
     * (untriaged / unreviewed / needs_review) while the validator accepted only
     * one, so they moved into the declaration. Origin kinds are not here either:
     * the declared origins group them, and the original kind stays verbatim under
     * 原始出处.
     */
    const statusLabels = {
      reference:'参考资料', draft:'草案', adopted:'已采纳', unknown:'待确认',
      resolved:'已处理',
      user:'用户', assistant:'Assistant', agent:'Agent', message:'文字来源', image:'图片来源',
      current:'当前适用', applicable:'当前适用', not_applicable:'当前不适用',
      historical:'历史反馈', unclear:'待确认', archived:'已归档',
      text_matched_original_export:'与原导出逐字一致', manual_image_read:'逐张阅读原图',
      image_read_and_copy_hash_matched:'已查看原图并核对副本摘要'
    };
    /** Which declared origin a source falls under; one that names no word takes the rest. */
    function originLabel(kind) {
      const word = String(kind ?? '').toLowerCase();
      const found = vocabulary.origins.find(origin => origin.match && origin.match.length
        ? origin.match.some(hint => word.includes(String(hint).toLowerCase()))
        : true);
      return found ? found.label : String(kind ?? '');
    }
    function element(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = String(text);
      return node;
    }
    function displayValue(value) {
      if (value === null) return '未记录';
      if (value === true) return '是';
      if (value === false) return '否';
      if (Object.hasOwn(vocabulary.triage, value)) return vocabulary.triage[value];
      return Object.hasOwn(statusLabels, value) ? statusLabels[value] : String(value);
    }
    function appendValue(container, value, depth = 0) {
      if (value && typeof value === 'object' && depth < 6) {
        if (Array.isArray(value)) {
          if (!value.length) { container.textContent = '未记录'; return; }
          const ul = element('ul', 'value-list');
          value.forEach(entry => { const li = element('li'); appendValue(li, entry, depth + 1); ul.append(li); });
          container.append(ul);
        } else {
          container.append(properties(value, depth + 1));
        }
      } else {
        container.textContent = value && typeof value === 'object' ? JSON.stringify(value) : displayValue(value);
      }
    }
    function properties(values, depth = 0) {
      const dl = element('dl', 'properties');
      Object.entries(values).forEach(([key, value]) => {
        if (value === undefined) return;
        const dt = element('dt', '', Object.hasOwn(labels, key) ? labels[key] : key);
        const dd = element('dd');
        appendValue(dd, value, depth);
        dl.append(dt, dd);
      });
      return dl;
    }
    function detail(title, content, nested = false) {
      const wrapper = element('details', nested ? 'nested-detail' : '');
      wrapper.append(element('summary', '', title));
      const body = element('div', 'detail-body');
      body.append(content);
      wrapper.append(body);
      return wrapper;
    }
    function imageBlock(block, item) {
      const asset = assets.get(block.asset_id);
      const link = element('a', 'image-link');
      link.href = asset.view_url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', '打开原图：' + item.title);
      const img = element('img');
      img.src = asset.view_url;
      img.alt = asset.original_filename || item.title;
      img.loading = 'lazy';
      img.addEventListener('error', () => {
        const failure = element('div', 'image-error', '图片暂时无法显示，可打开原图核对。');
        img.replaceWith(failure);
      }, {once:true});
      link.append(img, element('span', 'image-hint', '点击查看原图 ↗'));
      return link;
    }
    function card(item) {
      const article = element('article', 'card');
      const head = element('div', 'card-head');
      head.append(element('h2', 'card-title', item.title));
      const chips = element('div', 'chips');
      const hasText = item.content.some(block => block.type === 'text');
      const hasImage = item.content.some(block => block.type === 'image');
      chips.append(element('span', 'chip type', hasText && hasImage ? '图文' : hasImage ? '图片' : '文字'));
      const where = originLabel(sources.get(item.source_id)?.origin?.kind);
      if (where) chips.append(element('span', 'chip', where));
      const status = item.metadata?.triage?.status;
      if (status) chips.append(element('span', 'chip', displayValue(status)));
      head.append(chips);
      const body = element('div', 'body');
      item.content.forEach(block => {
        if (block.type === 'image') body.append(imageBlock(block, item));
        else {
          if (block.speaker) body.append(element('p', 'speaker', block.speaker));
          body.append(element('p', 'quote', block.text));
        }
      });
      article.append(head, body);
      const source = sources.get(item.source_id);
      const attrs = element('div');
      attrs.append(properties({id:item.id, owner:item.owner, state:item.state,
        source_id:source.id, kind:source.kind, origin:source.origin, sha256:source.sha256,
        asset_id:source.asset_id, attachment_ids:source.attachment_ids}));
      if (item.metadata?.triage) {
        attrs.append(detail('核对属性', properties(item.metadata.triage), true));
      }
      if (item.metadata?.transcription) {
        attrs.append(detail('图片转写属性', properties(item.metadata.transcription), true));
      }
      if (source.asset_id) {
        const asset = assets.get(source.asset_id);
        attrs.append(detail('原图属性', properties({id:asset.id,
          original_filename:asset.original_filename, path:asset.path,
          mime_type:asset.mime_type, sha256:asset.sha256}), true));
      }
      if (source.text) {
        attrs.append(detail('完整来源文字', element('p', 'source-text', source.text), true));
      }
      article.append(detail('来源与属性', attrs));
      const analysis = item.metadata?.analysis;
      if (analysis && (typeof analysis !== 'object' || Object.keys(analysis).length)) {
        const analysisBody = element('div');
        appendValue(analysisBody, analysis);
        article.append(detail('AI 整理', analysisBody));
      }
      return article;
    }
    const searchable = new Map(collection.items.map(item => [item.id,
      [item.title, ...item.content.filter(block => block.type === 'text')
        .flatMap(block => [block.text, block.speaker || ''])].join('\n').toLocaleLowerCase()]));
    function render() {
      const terms = search.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
      const matching = collection.items.filter(item =>
        (activeFilter === 'all' || item.content.some(block => block.type === activeFilter)) &&
        terms.every(term => searchable.get(item.id).includes(term)));
      const fragment = document.createDocumentFragment();
      matching.forEach(item => fragment.append(card(item)));
      list.replaceChildren(fragment);
      document.getElementById('empty').hidden = matching.length !== 0;
      document.getElementById('count').textContent = '显示 ' + matching.length + ' / ' + collection.items.length + ' 条反馈';
    }
    search.addEventListener('input', render);
    document.querySelectorAll('[data-filter]').forEach(button => {
      button.addEventListener('click', () => {
        activeFilter = button.dataset.filter;
        document.querySelectorAll('[data-filter]').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
        render();
      });
    });
    document.getElementById('collection-count').textContent = collection.sources.length + ' 个来源 · ' + collection.assets.length + ' 张独立图片';
    render();
  </script>
</body>
</html>
'''


def main() -> int:
    parser = argparse.ArgumentParser(description="从反馈 JSON 生成只读卡片视图")
    parser.add_argument("project_root", nargs="?", default=".", type=Path)
    args = parser.parse_args()
    root = args.project_root.resolve(strict=True)
    source = root / ".work/feedback/index.json"
    output = root / ".work/feedback/index.html"
    try:
        require(source.is_file(), f"反馈集合尚不存在：{source}")
        collection = load_collection(source, root, output)
        rendered = HTML.replace("__FEEDBACK_DATA__", safe_json(collection), 1).replace(
            "__FEEDBACK_VOCABULARY__", safe_json(declared_vocabulary(root)), 1
        )
        output.write_text(rendered, encoding="utf-8")
    except (OSError, ValueError, TypeError) as error:
        print(f"无法生成反馈预览：{error}", file=sys.stderr)
        return 1
    print(f"已生成 {output}（{len(collection['items'])} 条反馈，{len(collection['assets'])} 张图片）。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
