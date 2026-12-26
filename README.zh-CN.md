<div align="center">

<img src="apps/site/public/brand/align-mark.png" width="96" alt="Align" />

# Align

**把你已经在用的 AI 编程 Agent 放进同一个工作台。**<br/>
Claude Code、Codex、OpenCode、Cursor 等，在同一个项目里并行工作，用一棵工作树组织起来。

[![Release](https://img.shields.io/github/v/release/kevinflynn0503/align?include_prereleases&label=release)](https://github.com/kevinflynn0503/align/releases)
[![CI](https://github.com/kevinflynn0503/align/actions/workflows/ci.yml/badge.svg)](https://github.com/kevinflynn0503/align/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0%20%2B%20Multica-blue)](#许可)
![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-black?logo=apple)

[**下载 macOS 版**](https://github.com/kevinflynn0503/align/releases/latest/download/Align-mac-arm64.dmg) ·
[官网](https://align-site.pages.dev/) ·
[文档](https://align-site.pages.dev/docs/) ·
[English](README.md)

<img src="docs/images/channel-zh-light.png" alt="频道工作树" width="100%" />

</div>

## 为什么用 Align

你手里已经有很强的编程 Agent，缺的是一个地方，让几个 Agent 在同一个真实项目里一起干活而不乱：谁在做什么、什么在等你、改了什么。

- **本地、属于你**：不用注册，没有云端。Align 驱动你自己安装并登录好的 CLI。
- **一棵树，而不是一串聊天记录**：项目拆成频道和任务，每个任务有负责人、状态和验收标准，以普通文件存在仓库里（`.work/`）。
- **并行、隔离**：每个任务在自己的 Git 工作树里运行，结果是一个待审查的候选提交。
- **分层的 Agent**：前台看得到你所有的项目；每个项目一个总负责、每个频道一个负责人、每个任务一个执行者，各自记得该记的对话。

## 功能

<table>
<tr>
<td width="50%"><b>项目总览</b><br/>进度、正在运行的 Agent、等你处理和待审查的内容，都在一页里。<br/><br/><img src="docs/images/project-zh-light.png" alt="项目总览" /></td>
<td width="50%"><b>和总负责对话</b><br/>说一个目标，总负责提出频道和任务，你确认后它来派发。<br/><br/><img src="docs/images/lead-zh-light.png" alt="总负责对话" /></td>
</tr>
<tr>
<td width="50%"><b>你的 Agent 小队</b><br/>每个 Agent 是一个 CLI 加模型、技能和权限，谁在跑、谁在等一目了然。<br/><br/><img src="docs/images/agents-zh-light.png" alt="小队" /></td>
<td width="50%"><b>先审查，再合入</b><br/>运行结束是独立分支上的候选提交，跑完检查，你看过改动再合并。<br/><br/><img src="docs/images/review-zh-light.png" alt="审查" /></td>
</tr>
</table>

## 安装

1. 下载 **[Align macOS 版（Apple 芯片）](https://github.com/kevinflynn0503/align/releases/latest/download/Align-mac-arm64.dmg)**，拖进「应用程序」。
2. 安装并登录至少一个 Agent CLI，例如 [Claude Code](https://docs.anthropic.com/en/docs/claude-code) 或 [Codex](https://github.com/openai/codex)。
3. 打开 Align，选好前台 Agent，打开一个仓库。

Align 会自动更新：新版本在后台下载，下次重启时生效（**设置 → 关于与更新**）。

> **状态：早期预览。** 目前只支持 Apple 芯片的 macOS。正式发布包已用 Developer ID 签名并通过苹果公证，可以直接打开；请放在「应用程序」里，应用内更新才能生效。

## 支持的 Agent CLI

Claude Code · Codex · OpenCode · Cursor · GitHub Copilot · Kimi · Kiro · Antigravity · Hermes Agent · Pi · DeepSeek Harness

Align 从不改动你的全局 CLI 配置（`~/.claude`、`~/.codex` 等）；技能、MCP 和指令只在每次运行时注入。

## 一个任务怎么跑

1. 你把目标告诉项目总负责。
2. 它提出频道和任务（带验收标准），你确认后写入 `.work/`。
3. 任务并行运行，各自在独立的工作树里，带上 Align 的技能和 MCP 工具。
4. Agent 的提问和权限请求集中到一个收件箱。
5. 运行结束得到候选提交，自动跑检查，你审查后合并或退回。

## 从源码构建

环境：Node.js `24.18.x`、pnpm `11.17.0`（`corepack enable`）、Go `1.26+`。

```sh
pnpm install
pnpm dev                          # 桌面应用，连接真实 Host 和本机 CLI
pnpm --filter @align/ui dev       # 只开发 UI，使用 mock Host
pnpm verify                       # 格式、规则、架构、文档、类型、测试、构建
pnpm --filter @align/desktop package:mac   # DMG 输出到 apps/desktop/release/
```

## 参与贡献

欢迎提交 Issue 和 Pull Request，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按
[SECURITY.md](SECURITY.md) 私下报告。社区准则见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。

## 许可

Align 的原创代码采用 [Apache License 2.0](LICENSE)。仓库整体**不是**单一的 Apache-2.0：

- `third_party/multica/`（Agent 运行时所基于的 Multica 原始源码，构建时套用
  [PATCHES.md](third_party/multica/PATCHES.md) 中的补丁）以及
  [DERIVED.md](third_party/multica/DERIVED.md) 列出的文件来自
  [Multica](https://github.com/multica-ai/multica)，适用完整的 Multica License，其中限制托管服务和商业嵌入分发。Align 构建于 Multica 之上。
- `packages/plugin-kernel` 包含派生自 DeepSeek Harness 的 MIT 许可代码。

上游源码版本、许可证、校验和与修改记录见 [third_party/](third_party/)，归属说明见 [NOTICE](NOTICE)。

## 致谢

Align 构建于 [Multica](https://github.com/multica-ai/multica) 之上：它的 daemon 是 Align Agent 运行时的核心。
