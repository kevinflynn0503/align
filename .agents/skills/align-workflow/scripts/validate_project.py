#!/usr/bin/env python3
"""Validate the file-mode project references used by align-workflow."""
import sys
import hashlib
import json
from pathlib import Path

try:
    import yaml
except ImportError:
    raise SystemExit("需要 Python 3 和 PyYAML 才能校验项目。")


def validate(repo):
    repo = Path(repo).resolve()
    root = repo / ".work"
    errors = []

    def fail(message):
        errors.append(message)

    def path_at(base, value):
        if not isinstance(value, str) or not value:
            raise ValueError("缺少文件路径")
        path = (base / value).resolve()
        if not path.is_relative_to(base.resolve()):
            raise ValueError(f"路径越界: {value}")
        return path

    def read(path):
        value = yaml.safe_load(path.read_text())
        if not isinstance(value, dict):
            raise ValueError(f"应为 YAML 对象: {path}")
        return value

    try:
        project = read(root / "project.yaml")
        definition = read(path_at(root, project.get("definition")))
        node_list = read(path_at(root, project.get("nodes"))).get("nodes")
        context = read(path_at(root, project.get("context")))
        item_list = context.get("items")
        collection_list = context.get("collections", [])
        if not isinstance(node_list, list) or not isinstance(item_list, list):
            raise ValueError("nodes 和 items 应为数组")
        if not isinstance(collection_list, list):
            raise ValueError("collections 应为数组")
    except (OSError, ValueError, yaml.YAMLError) as exc:
        return [str(exc)]

    if project.get("format") != "align-workflow/v1":
        fail("不支持的项目文件版本")
    if project.get("mode") not in ("files", "host"):
        fail("mode 应为 files 或 host")
    if not project.get("id") or not project.get("title"):
        fail("项目缺少 id 或 title")

    def index(values, label):
        result = {}
        for value in values:
            if not isinstance(value, dict) or not isinstance(value.get("id"), str):
                fail(f"{label}缺少有效 id")
                continue
            key = value["id"]
            if not key or key in result:
                fail(f"{label} id 为空或重复: {key}")
            result[key] = value
        return result

    nodes, items = index(node_list, "节点"), index(item_list, "上下文")
    collections = index(collection_list, "集合")
    collection_items = set()

    def rows(data, field, label):
        values = data.get(field)
        if not isinstance(values, list):
            fail(f"{label}.{field} 应为数组")
            return {}
        return index(values, f"{label}.{field}")

    def check_hash(raw, expected, label):
        if not isinstance(expected, str) or hashlib.sha256(raw).hexdigest() != expected.lower():
            fail(f"哈希不一致或缺失: {label}")

    def relative_file(value):
        if isinstance(value, str) and Path(value).is_absolute():
            raise ValueError(f"应使用仓库相对路径: {value}")
        return path_at(repo, value)

    def feedback_view():
        views = definition.get("views")
        if not isinstance(views, dict):
            return {}
        for view in views.values():
            if isinstance(view, dict) and "feedback" in (view.get("kinds") or []):
                return view
        return {}

    # The 核对 words the project declares, so one state cannot end up with three
    # names across the screen, this validator and the renderer. A definition that
    # declares none keeps the set this validator has always accepted.
    declared_triage = [
        entry["key"]
        for entry in feedback_view().get("triage_states") or []
        if isinstance(entry, dict) and isinstance(entry.get("key"), str) and entry["key"]
    ]
    triage_states = tuple(declared_triage) or ("unreviewed", "reviewed", "needs_clarification")

    def check_declared_feedback_vocabulary():
        view = feedback_view()
        for field in ("origins", "triage_states"):
            entries = view.get(field)
            if entries is None:
                continue
            if not isinstance(entries, list) or not entries:
                fail(f"反馈视图的 {field} 应为非空数组")
                continue
            keys = []
            for position, entry in enumerate(entries):
                if not isinstance(entry, dict):
                    fail(f"{field} 条目应为对象")
                    continue
                key, word = entry.get("key"), entry.get("label")
                if not isinstance(key, str) or not key or not isinstance(word, str) or not word:
                    fail(f"{field} 条目缺少 key 或 label")
                    continue
                keys.append(key)
                match = entry.get("match")
                if field == "origins":
                    if match is not None and (
                        not isinstance(match, list)
                        or any(not isinstance(hint, str) or not hint for hint in match)
                    ):
                        fail(f"来源 match 应为非空字符串数组: {key}")
                    elif not match and position != len(entries) - 1:
                        fail(f"只有最后一个来源可以匹配全部: {key}")
                elif match is not None:
                    fail(f"核对状态不使用 match: {key}")
            if len(set(keys)) != len(keys):
                fail(f"{field} 的 key 重复")

    check_declared_feedback_vocabulary()

    def check_triage(triage, label):
        if not isinstance(triage, dict) or triage.get("status") not in triage_states:
            fail(f"反馈核对状态无效: {label}")
        elif triage.get("applicability") not in ("unknown", "current", "resolved", "not_applicable"):
            fail(f"反馈适用性无效: {label}")

    def feedback(data, label):
        if data.get("schema") != "align-feedback/v1":
            fail(f"不支持的反馈集合版本: {label}")
            return {}
        assets = rows(data, "assets", label)
        sources = rows(data, "sources", label)
        records = rows(data, "items", label)
        for key, asset in assets.items():
            if not isinstance(asset.get("mime_type"), str) or not asset["mime_type"].startswith("image/"):
                fail(f"图片媒体类型无效: {label}/{key}")
            if not isinstance(asset.get("original_filename"), str) or not asset["original_filename"]:
                fail(f"图片缺少原始文件名: {label}/{key}")
            try:
                path = relative_file(asset.get("path"))
                if not path.is_file():
                    fail(f"图片文件不存在: {label}/{key}")
                else:
                    check_hash(path.read_bytes(), asset.get("sha256"), f"{label}/{key}")
            except (OSError, ValueError) as exc:
                fail(f"{label}/{key}: {exc}")

        source_assets = {}
        for key, source in sources.items():
            kind = source.get("kind")
            if kind not in ("message", "image"):
                fail(f"反馈来源种类无效: {label}/{key}")
            if not isinstance(source.get("origin"), dict):
                fail(f"反馈缺少结构化出处: {label}/{key}")
            attachments = source.get("attachment_ids", [])
            allowed = set()
            if not isinstance(attachments, list):
                fail(f"来源 attachment_ids 应为数组: {label}/{key}")
            else:
                for attachment in attachments:
                    if not isinstance(attachment, str) or attachment not in assets:
                        fail(f"来源附件不存在: {label}/{key} -> {attachment}")
                    elif attachment in allowed:
                        fail(f"来源附件重复: {label}/{key} -> {attachment}")
                    else:
                        allowed.add(attachment)
            if kind == "message":
                text = source.get("text")
                if not isinstance(text, str):
                    fail(f"消息原文无效: {label}/{key}")
                else:
                    check_hash(text.encode("utf-8"), source.get("sha256"), f"{label}/{key}")
            elif kind == "image":
                asset_id = source.get("asset_id")
                if not isinstance(asset_id, str) or asset_id not in assets:
                    fail(f"图片来源附件不存在: {label}/{key} -> {asset_id}")
                else:
                    allowed.add(asset_id)
                    if source.get("sha256") is not None and source["sha256"] != assets[asset_id].get("sha256"):
                        fail(f"图片来源与附件哈希不一致: {label}/{key}")
            source_assets[key] = allowed

        for key, item in records.items():
            if item.get("kind") != "feedback" or item.get("state") != "reference":
                fail(f"集合记录必须为 feedback/reference: {label}/{key}")
            source_id = item.get("source_id")
            source = sources.get(source_id) if isinstance(source_id, str) else None
            if source is None:
                fail(f"反馈来源不存在: {label}/{key} -> {source_id}")
            metadata = item.get("metadata")
            if not isinstance(metadata, dict):
                fail(f"反馈 metadata 应为对象: {label}/{key}")
            else:
                check_triage(metadata.get("triage"), f"{label}/{key}")
                if not isinstance(metadata.get("analysis"), dict):
                    fail(f"反馈 analysis 应为对象: {label}/{key}")
            content = item.get("content")
            if not isinstance(content, list) or not content:
                fail(f"反馈 content 应为非空数组: {label}/{key}")
                continue
            for block in content:
                if not isinstance(block, dict):
                    fail(f"反馈内容块应为对象: {label}/{key}")
                    continue
                if block.get("type") == "text":
                    text = block.get("text")
                    if not isinstance(text, str) or not text:
                        fail(f"反馈文本块无效: {label}/{key}")
                    elif source and source.get("kind") == "message":
                        original = source.get("text")
                        if not isinstance(original, str) or text not in original:
                            fail(f"反馈文本不属于原始消息: {label}/{key}")
                    # Image text is manual transcription; this validator does not perform OCR.
                    if "speaker" in block and not isinstance(block["speaker"], str):
                        fail(f"反馈说话人无效: {label}/{key}")
                elif block.get("type") == "image":
                    asset_id = block.get("asset_id")
                    if not isinstance(asset_id, str) or asset_id not in assets:
                        fail(f"反馈图片不存在: {label}/{key} -> {asset_id}")
                    elif source and asset_id not in source_assets[source_id]:
                        fail(f"反馈图片未关联到该来源: {label}/{key} -> {asset_id}")
                else:
                    fail(f"反馈内容块类型无效: {label}/{key}")
        return records

    for key, collection in collections.items():
        if collection.get("kind") != "feedback":
            fail(f"不支持的集合种类: {key}")
            continue
        try:
            data = json.loads(relative_file(collection.get("path")).read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                raise ValueError("反馈集合应为 JSON 对象")
        except (OSError, ValueError) as exc:
            fail(f"{key}: {exc}")
            continue
        for item_id, item in feedback(data, key).items():
            if item_id in items:
                fail(f"全局上下文 id 重复: {item_id}")
                continue
            items[item_id] = item
            collection_items.add(item_id)
    types = definition.get("types", {})
    if not isinstance(types, dict) or not types:
        return errors + ["types 应为非空对象"]
    for key, spec in types.items():
        if not isinstance(spec, dict):
            fail(f"类型定义无效: {key}")
            continue
        if spec.get("role") not in ("project", "scope", "work", "task"):
            fail(f"类型角色无效: {key}")
        if not spec.get("label") or not spec.get("states"):
            fail(f"类型缺少名称或状态: {key}")
        for child in spec.get("children", []):
            if child not in types:
                fail(f"未知子类型: {key} -> {child}")
    views = definition.get("views", {})
    if not isinstance(views, dict):
        fail("views 应为对象")
    else:
        for key, view in views.items():
            if not isinstance(view, dict) or not view.get("label") or not view.get("purpose"):
                fail(f"视图缺少名称或用途: {key}")
            elif view.get("source") not in ("nodes", "context", "runtime"):
                fail(f"视图数据来源无效: {key}")
    root_id = project.get("root_node")
    if root_id not in nodes:
        fail("根节点不存在")

    # Identities are project definitions. Archived entries remain valid references
    # in historical work; runtime eligibility is checked by the Host at dispatch.
    identities = {}
    for kind, filename, field in (("agent", "agents.yaml", "agents"),
                                  ("person", "people.yaml", "people")):
        try:
            path = path_at(root, filename)
            identities[kind] = rows(read(path), field, filename) if path.exists() else {}
        except (OSError, ValueError, yaml.YAMLError) as exc:
            fail(str(exc))
            identities[kind] = {}

    def identity(value, label, kinds=("agent", "person")):
        if not isinstance(value, dict) or value.get("kind") not in kinds:
            fail(f"身份引用无效: {label}")
            return
        kind, key = value["kind"], value.get("id")
        if not isinstance(key, str) or key not in identities[kind]:
            fail(f"身份不存在: {label} -> {kind}:{key}")

    # Retired squads.yaml is historical evidence, not a second roster or write authority.
    # Existing node.assignment squad references remain readable; only Agent/Person may be
    # supplied by current Host write APIs. This validator observes files and never migrates them.
    for key, node in nodes.items():
        spec = types.get(node.get("type"), {})
        if not isinstance(spec, dict):
            spec = {}
        if not node.get("title") or node.get("state") not in spec.get("states", []):
            fail(f"节点名称、类型或状态无效: {key}")
        parent = node.get("parent")
        if key == root_id:
            if parent or spec.get("role") != "project":
                fail("根节点应为无父节点的 project")
        elif parent not in nodes:
            fail(f"父节点不存在: {key} -> {parent}")
        elif node.get("type") not in types.get(nodes[parent].get("type"), {}).get("children", []):
            fail(f"不允许的父子类型: {parent} -> {key}")
        legacy = node.get("agent")
        assignment = node.get("assignment")
        if isinstance(assignment, dict) and assignment.get("kind") == "squad":
            if not isinstance(assignment.get("id"), str) or not assignment["id"]:
                fail(f"历史小队引用缺少 id: {key}")
        elif assignment is not None:
            identity(assignment, f"节点 {key}.assignment")
        if legacy:
            old = {"kind": "agent", "id": legacy}
            identity(old, f"节点 {key}.agent")
            if "assignment" in node and assignment != old:
                fail(f"新旧指派冲突: {key}")
        for field, targets in (("affects", nodes), ("depends_on", nodes), ("inputs", items), ("outputs", items)):
            refs = node.get(field, [])
            if not isinstance(refs, list):
                fail(f"{key}.{field} 应为数组")
                continue
            for target in refs:
                if not isinstance(target, str) or target not in targets:
                    fail(f"引用不存在: {key}.{field} -> {target}")

    for field in ("parent", "depends_on"):
        active, seen = set(), set()

        def visit(key):
            if key in active:
                fail(f"{field} 存在循环: {key}")
                return
            if key in seen or key not in nodes:
                return
            active.add(key)
            refs = [nodes[key].get(field)] if field == "parent" else nodes[key].get(field, [])
            for target in refs if isinstance(refs, list) else []:
                if isinstance(target, str):
                    visit(target)
            active.remove(key)
            seen.add(key)

        for key in nodes:
            visit(key)

    for key, item in items.items():
        if item.get("owner") not in nodes or not item.get("title"):
            fail(f"上下文维护者或名称无效: {key}")
        if item.get("kind") not in definition.get("context_kinds", []):
            fail(f"上下文种类无效: {key}")
        if item.get("state") not in definition.get("context_states", []):
            fail(f"上下文状态无效: {key}")
        if key in collection_items:
            # Collection records are addressed by ID; their source and content replace per-card files.
            continue
        if bool(item.get("path")) == bool(item.get("url")):
            fail(f"上下文需且仅需 path 或 url: {key}")
        elif item.get("path"):
            try:
                path = path_at(repo, item["path"])
                if not path.is_file():
                    fail(f"上下文文件不存在: {key} -> {item['path']}")
                if path.is_relative_to(repo / ".archive") and item.get("state") != "reference":
                    fail(f"归档只能作为参考: {key}")
            except ValueError as exc:
                fail(f"{key}: {exc}")
        elif not str(item["url"]).startswith(("https://", "http://")):
            fail(f"无效外部地址: {key}")
        preview = item.get("preview")
        if preview and (not isinstance(preview, dict) or preview.get("status") not in ("unconfigured", "available", "unavailable")):
            fail(f"预览状态无效: {key}")
        if item.get("kind") == "feedback":
            source, triage = item.get("source", {}), item.get("triage", {})
            if not isinstance(source, dict) or not source.get("kind"):
                fail(f"反馈缺少结构化来源: {key}")
                continue
            check_triage(triage, key)
            try:
                original = path_at(repo, source.get("record_path"))
                if not original.is_file():
                    fail(f"反馈原文或原图不存在: {key}")
                elif source.get("sha256") and hashlib.sha256(original.read_bytes()).hexdigest() != source["sha256"]:
                    fail(f"反馈原件哈希不一致: {key}")
                for attachment in source.get("attachments", []):
                    image = path_at(repo, attachment.get("path"))
                    if not image.is_file() or hashlib.sha256(image.read_bytes()).hexdigest() != attachment.get("sha256"):
                        fail(f"附件不存在或哈希不一致: {key}")
            except (ValueError, OSError) as exc:
                fail(f"{key}: {exc}")
    return errors


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("用法: validate_project.py <项目根目录>")
    issues = validate(sys.argv[1])
    print("\n".join(issues) if issues else "项目定义、节点关系与上下文文件校验通过。")
    raise SystemExit(1 if issues else 0)
