# 快速上手

十分钟内，从安装到合并第一项工作。

## 你需要什么

- 一台 Mac（Apple Silicon）。macOS 是目前唯一验证过的桌面平台。Windows 即将支持。
- 一个 git 仓库。
- 至少一款已安装并登录的 AI CLI，比如 `claude` 或 `codex`。没有也能先用，见[不连接 Agent 能做什么](#不连接-agent-能做什么)。

## 安装

### macOS（DMG）

1. 从 [Releases](https://github.com/kevinflynn0503/align/releases/latest) 下载 `Align-mac-arm64.dmg`。只有 Apple 芯片（arm64）版本，没有 Intel 版。
2. 打开 DMG，把 Align 拖进「应用程序」，再从「应用程序」里打开。

::: info 签名与更新
正式发布的 Align 使用 Developer ID 签名并通过苹果公证，可以直接打开，不需要右键。
应用内更新要求 Align 位于「应用程序」文件夹。直接在挂载的 DMG 里运行无法更新。
:::

### Windows

即将支持。

### 从源码构建

环境要求：

| 工具 | 版本 |
| --- | --- |
| Node.js | 24.18.x（`engineStrict` 开启，其他版本安装会失败） |
| pnpm | 11.17.0（`corepack enable` 即可） |
| Go | 编译 Multica daemon 用，版本以 `third_party/multica/<提交>/server/go.mod` 为准 |

```sh
pnpm install

# 桌面端开发，连接真实 Host 和本机 CLI
pnpm dev

# 打包 macOS DMG，产物在 apps/desktop/release/
pnpm --filter @align/desktop package:mac
```

::: warning 本地构建不是正式发布包
用 `package:dir` 在本机打出的应用只有 ad-hoc 签名，没有公证。第一次打开时，macOS 可能提示无法验证开发者；在「应用程序」里右键 Align，选「打开」，再确认一次即可。
:::

只想看界面：`pnpm --filter @align/ui dev`，它使用模拟 Host，不会运行任何 CLI。

## 首次启动

第一次打开会进入引导，共三步：**目标与上下文**、**连接 Agent**、**第一项工作**。

```mermaid
flowchart LR
  A[打开仓库] --> B[写目标]
  B --> C[选 Agent]
  C --> D[第一项工作]
  D --> E[接受]
  E --> F[运行]
  F --> G[评审]
  G --> H[合并]
```

### 1. 打开仓库

选择你的项目文件夹。Align 会在仓库里创建 `.work/` 目录保存项目定义和工作记录。

### 2. 写目标

选一个起点（做一个产品或功能、修复一个问题、调研和做决定、跑一个实验），再用一两句话写你想先完成什么。例如：

> 检查快速开始文档，让新同事能按步骤运行项目。

### 3. 选 Agent

Align 会探测这台电脑上的 CLI，并列出可用的。

1. 选一个已安装的 CLI。
2. 如果它还没登录，按卡片上的提示在终端里登录，再切回 Align，会自动重新探测。
3. 没装的 CLI 会折叠在列表下方，展开能看到安装命令。

Align 使用 CLI 自己的登录态，不读取密码。

### 4. 第一项工作

总负责（Ada）先只读你的仓库，再提出一项能独立完成、能验收的小工作，带验收条件。

1. 看提议。满意就点**接受并写入**。工作会写进 `.work/nodes.yaml`。
2. 点**运行**。Align 为它建一个独立工作树，启动你选的 CLI。
3. 运行中如果 Agent 需要权限或要问你问题，会出现在**待我处理**里。答复后它继续。
4. 运行结束后，任务进入待评审。看 diff 和检查结果。
5. 满意就点**合并**。不满意就点**打回**并写原因，Agent 在同一分支继续。

::: tip 合并始终由人确认
Align 不会自动合并。检查失败时，合并按钮不可用。
:::

## 不连接 Agent 能做什么

引导里可以点“先跳过”。没有 Agent 时仍可以：

- 浏览和编辑工作树。
- 编辑上下文文档、做批注。
- 写笔记、管理记忆。
- 预览 UI 组件库。

不能做的：让总负责拆解、派发任务、让 Agent 运行。随时可以回到 Agent 页补连。

## 下一步

- 想了解每个名词：[核心概念](/concepts)
- 想逐个功能看：[使用指南](/guides/)
- 想接更多 CLI：[接入](/integrations)
