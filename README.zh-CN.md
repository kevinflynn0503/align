<div align="center">

<img src="apps/site/public/brand/align-mark.png" width="88" alt="Align" />

# Align

**在同一座本地仓库里并行调度 Claude Code 与 Codex，告别同目录改乱代码与十几个终端窗格漏看确认。**<br/>
用纯文本 `.work/nodes.yaml` 按频道拆解任务，写代码任务默认独立 Git worktree 检出，看完红绿 Diff 与检查输出再由你决定合入或打回。

[**下载 Align v0.1.1 (`Align-mac-arm64.dmg`)**](https://github.com/kevinflynn0503/align/releases/download/v0.1.1/Align-mac-arm64.dmg) ·
[v0.1.1 版本说明](https://github.com/kevinflynn0503/align/releases/tag/v0.1.1) ·
[在线演示](https://align-site.pages.dev/showcase/?lang=zh) ·
[官网](https://align-site.pages.dev/?lang=zh) ·
[文档](https://align-site.pages.dev/docs/) ·
[English](README.md)

<sub>完全免费 (`$0`) · 100% 开源 · 无需注册账号 · Apple 公证签名直开 · 从不改动 `~/.claude` 与 `~/.codex`</sub>

<br/><br/>

<img
  src="https://align-site.pages.dev/assets/align_hero_demo.gif"
  alt="Align 8 秒界面实录 · 频道工作树、黑板报待我处理队列与候选 Diff 审查"
  width="100%"
/>

<sub>8 秒连续界面实录（录制自内置演示项目 `@align/ui` + `@align/mock`） · `#桌面外壳` 工作树 → `黑板报` 待我处理 → `+31 -4` 候选 Diff 与 `pnpm typecheck` / `pnpm test` 全绿结果。</sub>

<br/><br/>

```bash
brew install --cask kevinflynn0503/tap/align
```

<sub>仅限 macOS 12+ Apple 芯片（`arm64`） · Apple 公证签名直开（约 `156 MiB`） · 也可<a href="https://github.com/kevinflynn0503/align/releases/download/v0.1.1/Align-mac-arm64.dmg">直接下载 `Align-mac-arm64.dmg`</a></sub>

<br/><br/>

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
![macOS Apple Silicon](https://img.shields.io/badge/macOS-Apple%20Silicon%20(arm64)-black?logo=apple)
[![Release](https://img.shields.io/github/v/release/kevinflynn0503/align?include_prereleases&label=release)](https://github.com/kevinflynn0503/align/releases)
[![CI](https://github.com/kevinflynn0503/align/actions/workflows/ci.yml/badge.svg)](https://github.com/kevinflynn0503/align/actions/workflows/ci.yml)
[![GitHub Stars](https://img.shields.io/github/stars/kevinflynn0503/align?style=social)](https://github.com/kevinflynn0503/align)

</div>

---

## 为什么同时跑 3 个以上 CLI 会把原生终端标签页搞乱

单开一个终端跑单条任务其实很顺手。

真正失控发生在同一仓库并行推进 3 个以上任务时。两个会话踩进同一份工作目录互相覆盖，某个 Agent 卡在 `[y/N]` 权限确认里静默干等，或者根本对不上那次绿灯测试跑在改代码前还是改代码后。

| 对比维度 | **Align（`.work/` + Git worktree）** | **10 个 `tmux` 窗格** | **云端 Agent 沙箱** |
| --- | --- | --- | --- |
| **工作状态** | 纯文本 `.work/nodes.yaml`、`modules/*.md` 与 `decisions/*.md` 随 Git 版本化 | 分散在临时终端滚屏里，关窗即丢 | 存在厂商托管数据库，绑定云账号 |
| **并行代码隔离** | 独立写代码任务默认分配独立 Git worktree，封存候选提交并绑定检查输出 | 手写 `git worktree` 脚本，或同检出目录互相覆盖 | 远端虚拟机克隆仓库，靠 PR 回传 |
| **等待你拍板** | 频道 **黑板报 → 待我处理** 集中收拢提问、权限请求与待审 Diff | 散落在 6–10 个窗格里静默卡死 | 拆散在网页后台与 PR 通知里 |
| **CLI 与模型自由** | 混用 11 款本机 CLI，不碰 `~/.claude` 与 `~/.codex` 全局配置 | 可跑任意 CLI，但无依赖与验收结构 | 绑定单一厂商执行环境与算力计费 |
| **费用** | **`$0` · 100% 开源免费**（各 CLI 沿用你自己的供应商登录与额度） | `$0` · 开源 | 席位订阅费 + 云端算力账单 |

## 30 秒跑起来（macOS Apple 芯片 / `arm64`）

1. **登录至少一款本机 AI CLI** — 例如 [Claude Code](https://code.claude.com/docs/en/overview)（`claude`）、[Codex](https://github.com/openai/codex)（`codex`）或 [OpenCode](https://opencode.ai/)（`opencode`）。
2. **一行装入应用并直开** — 在终端执行 `brew install --cask kevinflynn0503/tap/align`，或手动下载 **[`Align-mac-arm64.dmg`（`v0.1.1`）](https://github.com/kevinflynn0503/align/releases/download/v0.1.1/Align-mac-arm64.dmg)** 把 **Align** 拖进 `/Applications`。
3. **打开本地仓库派活审 Diff** — 选定前台或项目总负责 Agent，确认计划写入 `.work/nodes.yaml`，跑完后从频道 **黑板报 → 待我处理 → 审阅改动** 核对候选 Diff 与检查结果再合并。

### 苹果公证签名、免账号与安全边界

官方 `Align-mac-arm64.dmg`（`v0.1.1`）已使用 Apple Developer ID 签名并通过苹果公证（`spctl` 与 `stapler` 校验通过），双击拖入 `/Applications` 后直接运行，无需绕过拦截。

请将应用保留在 `/Applications` 目录内，确保 **设置 → 关于与更新** 中的应用内更新正常生效。右键点「打开」只适用于你自己从源码编译的未公证本地构建包。

无需注册任何 Align 账号，也没有 Align 云端中转服务器。Align 从不改写 `~/.claude`、`~/.codex` 或 `~/.config/opencode` 全局配置，协作技能与 MCP 工具仅在单次运行时按需注入。

当前桌面安装包仅支持 **macOS Apple 芯片（`arm64`）**，暂不支持 Intel Mac、Linux 与 Windows。本机调度不等于内置离线大模型，也不提供操作系统级容器隔离，各 CLI 仍按你本机登录的供应商通道联网并消耗对应额度。

## 什么时候直接用原生终端或 `tmux` 更省事，什么时候该用 Align

说实话，并不是每次写代码都需要打开工作台。

**直接留在原生终端或 `tmux` 更省事的场景**

- 只在单个分支上让一个 CLI 随手改几行代码，原地敲 `git diff` 就能看清全貌。
- 主力环境在 Linux、Windows、Intel Mac 或远程 SSH 开发机上，`tmux` 在哪都能原生跑。
- 需要常驻挂载本地开发服务器、文件监听或实时日志流（这类常驻面板继续放 `tmux`，Align 不会强行接管你已有的 `tmux` 会话）。
- 20 行 `git worktree` 启动脚本已经够用，从不混淆某次测试结果对应哪一版需求与提交哈希。

**该换用 Align 的场景**

- 同一仓库同时跑 2–4 个本机 CLI（比如 Claude Code 写功能实现，Codex 并行补回归测试），需要默认隔开写代码目录。
- Agent 的追问、写文件权限确认与待审改动经常散在七八个终端标签里漏看，需要统一收进 **待我处理** 队列。
- 希望把任务依赖（`depends_on`）、固定规范文档与关键决策存进仓库 `.work/` 目录随 Git 留痕，别聊完就淹没在终端滚屏里。
- 要求每次代码任务结束都封存为针对项目目标分支（`baseBranch` 或当前分支）的候选提交，把 `typecheck` / `test` 检查日志钉死在该次提交哈希上，审过红绿 Diff 再合入。

## 核心界面视图

<table>
<tr>
<td width="50%">
<b>项目总览与四大标签</b><br/>
在「项目总览」「PR 与分支」「执行工作区」（查看活跃检出与清理磁盘）和「上下文」之间直切。<br/><br/>
<img src="docs/images/project-zh-light.png" alt="项目总览" />
</td>
<td width="50%">
<b>项目总负责与固定上下文</b><br/>
把设计规范固定在频道里，与总负责讨论目标并确认拆解卡片后，再写入 <code>.work/nodes.yaml</code>。<br/><br/>
<img src="docs/images/lead-zh-light.png" alt="总负责对话" />
</td>
</tr>
<tr>
<td width="50%">
<b>本机 CLI 小队、技能与 MCP</b><br/>
为不同角色绑定本机 CLI、模型、技能与权限，一眼看清谁在执行、谁在等确认。<br/><br/>
<img src="docs/images/agents-zh-light.png" alt="小队" />
</td>
<td width="50%">
<b>候选提交 Diff 与检查把关</b><br/>
核对统一或并排 Diff、目标分支对齐状态与检查日志，确认无误再合并，不满意填原因打回。<br/><br/>
<img src="docs/images/review-zh-light.png" alt="审查" />
</td>
</tr>
</table>

## 已适配的本机 Agent CLI

Claude Code · Codex · OpenCode · Cursor Agent · GitHub Copilot · Kimi Code · Kiro · Antigravity · Hermes Agent · Pi · DeepSeek Harness

## 一个任务从目标到合入怎么跑

```mermaid
flowchart LR
  You -->|目标与上下文| Lead[项目总负责]
  Lead -->|提议卡| You
  You -->|确认写入 .work/| Tree[频道工作树]
  Tree -->|写代码任务 A| E1[执行者 · Git worktree A]
  Tree -->|写代码任务 B| E2[执行者 · Git worktree B]
  E1 & E2 -->|候选提交| Review[配置检查 + 人工审 Diff]
  Review -->|合并或打回| Target[(项目目标分支)]
```

1. 在项目或频道 **上下文** 中固定接口规范与约束，把目标告诉项目总负责。
2. 确认总负责提出的任务拆解、依赖顺序与验收条件，落盘写入 `.work/nodes.yaml`。
3. 独立写代码任务并行派发到各自的 Git worktree，按次挂载 6 个内置协作技能与 `align` MCP 工具（纯讨论与只读问答保持轻量，不额外乱建分支）。
4. 运行中的提问、权限确认与完工候选统一推入频道 **黑板报 → 待我处理**。
5. 候选提交自动跑完项目配置的检查项，你看完 Diff 与检查输出（也可派给 `reviewer` 角色做跨模型复核），再决定合入目标分支或带具体意见打回。

## 从源码构建

环境要求为 Node.js `24.18.x`、pnpm `11.17.0`（`corepack enable`）、Go `1.26+`。

```sh
git clone https://github.com/kevinflynn0503/align.git
cd align
pnpm install
pnpm dev                                   # 启动桌面端，连接真实 Host 与本机 CLI
pnpm --filter @align/ui dev                # 仅调试前端 UI，连接 mock Host
pnpm verify                                # 格式、规则、架构、文档、类型、测试、构建全量校验
pnpm --filter @align/desktop package:mac   # 本地打包 DMG 输出至 apps/desktop/release/
```

## 仓库目录结构

| 路径 | 说明 |
| --- | --- |
| `apps/desktop` | Electron 桌面壳、窗口管理、Host 进程与打包配置 |
| `apps/site`、`apps/docs` | 官网、在线交互演示与中英文档站 |
| `packages/contracts` | 核心对象模型、Host 接口、事件与命令契约 |
| `packages/real-host` | `.work/` 记录、CLI 运行时、Git 工作区、检查验证、MCP 与技能 |
| `packages/ui` | 桌面端与浏览器共用的产品前端界面 |
| `packages/mock` | 用于 UI 开发、自动化测试与网页演示的模拟 Host |
| `packages/plugin-kernel` | 个人应用与 DeepSeek Harness 客户端插件沙盒 |
| `packages/cli` | `align` 命令行工具 |
| `resources` | 项目模板与内置协作技能 |
| `tooling`、`third_party` | 校验脚本与锁定的上游运行时源码 |

## 工程实战指南与深度对比（英文长文）

想深入对比多 CLI 并行隔离方案与代码审查流程，可直接阅读刚上线的 3 篇实战指南与架构对比。

- [如何在同一座 Mac 仓库并行跑 Claude Code 与 Codex 且不踩坏文件与 Git 状态](https://align-site.pages.dev/guides/claude-code-vs-codex-parallel)
- [Align 对比 `tmux` 与手写 `git worktree` 脚本：诚实取舍指南](https://align-site.pages.dev/guides/align-vs-tmux-and-git-worktree)
- [合并前如何审查 AI Agent 代码 Diff：4 项必查门禁与候选提交流程](https://align-site.pages.dev/guides/how-to-review-ai-agent-diffs)
- [Align 对比云端 Agent 沙箱与原生 Tmux](https://align-site.pages.dev/vs/cursor-and-tmux)

## 点个 Star、参与贡献与维护者

Align 是纯粹的开源免费项目（`$0`，无任何付费档位）。不过你要是也烦透了在十几个终端窗格里找刚才那段测试输出，欢迎点一颗 **GitHub Star**，帮更多偏爱本地工作流的开发者看到它。

提交 Issue 或 Pull Request 前请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。安全漏洞请按 [SECURITY.md](SECURITY.md) 私密上报，社区行为准则见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。由 [Kevin](https://kevinflynn.pages.dev/) 创建并维护。

## 开源许可

Align 的原创代码采用 [Apache License, Version 2.0](LICENSE)。请注意仓库整体**并非**单一 Apache-2.0 许可。

- `third_party/multica/`（构建 Agent 运行时所用的上游 Multica 原始源码，构建时应用 [PATCHES.md](third_party/multica/PATCHES.md) 中的补丁）与 [DERIVED.md](third_party/multica/DERIVED.md) 所列文件来自 [Multica](https://github.com/multica-ai/multica)，遵循完整 Multica License（限制托管服务与商业嵌入式分发）。
- `packages/plugin-kernel` 包含派生自 DeepSeek Harness 的 MIT 许可代码。

锁定的上游版本、许可证原文、校验和与变更记录见 [third_party/](third_party/)，完整归属说明见 [NOTICE](NOTICE)。

## 致谢

Align 构建于 [Multica](https://github.com/multica-ai/multica) 之上，其 daemon 构成了 Align 本地 Agent 运行时的核心底座。
