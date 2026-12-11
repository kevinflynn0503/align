# Align

一款本地桌面工作台，让你已经在用的 AI 编程 CLI（Claude Code、Codex、OpenCode、Cursor
等）在同一个项目里同时工作。

[English](README.md) · [官网](https://align-site.pages.dev/?lang=zh) ·
[文档](https://align-site.pages.dev/docs/) · [下载](https://align-site.pages.dev)

- 不需要账号，也没有云服务。Align 在你的电脑上运行，调用你已经安装并登录的 CLI。
- 工作按树组织：项目、频道、工作项和子任务，每一项都有优先级、状态和负责的 Agent。
- 每个任务在独立的 Git worktree 里执行，结果以候选提交返回，由你评审后合并。
- 项目定义、工作项和笔记以纯文本保存在仓库的 `.work/` 目录；运行日志和应用状态保存在仓库外的
  `~/.align/`。

> **状态：早期预览（v0.1）。** 目前只在 Apple Silicon 的 macOS 上测试过。Windows 安装包由 CI
> 构建，尚未经过测试。

## 安装

从 [Releases](https://align-site.pages.dev) 下载最新的 `.dmg`（macOS）或 `.exe`（Windows）。

安装包没有经过公证。第一次在 macOS 上打开时，右键点击 `Align.app`，选择「打开」。

还需要至少安装并登录一款支持的 CLI，例如 `claude` 或 `codex`。只浏览和编辑工作树时不需要。

## 支持的 CLI

所有 CLI 都经由 Align 的 Agent 运行时（`align-runtime`，由 Align 的 Host 启动并提供服务）运行：
Claude Code、Codex、DeepSeek Harness、Kiro、Antigravity、OpenCode、Cursor、GitHub Copilot、Kimi、
Hermes Agent 和 Pi。消息里附带的图片和文件会交给 Agent，Agent 交回的文件会出现在对话里。

Align 不会写入你的全局 CLI 配置（`~/.claude`、`~/.codex`、`~/.config/opencode`）。技能、MCP
服务和指令通过每次运行的独立目录、命令参数和环境变量注入。

## 一个任务怎么执行

1. 你把目标告诉总负责 Agent。
2. 总负责提出拆分方案，每个工作项带验收条件。你接受后写入 `.work/`。
3. 派发后的工作项并行执行，每项在独立 worktree（分支 `agent/<task>`）中运行，并挂载内置角色技能
   和 `align` MCP 服务。
4. Agent 的提问和权限请求集中出现在一个收件箱里。
5. 运行结束后，Align 生成候选提交、同步目标分支并运行项目检查。你查看 diff，合并或打回。

当前限制：拆分方案只能接受或忽略，不能直接编辑；合并始终需要人确认；路径认领只提示重叠，不会阻止；
跨模型审查需要手动派发。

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
