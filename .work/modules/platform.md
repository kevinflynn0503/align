# 本地平台

平台把工作数据、外部 CLI 和桌面窗口装配成可持续运行的产品，负责项目范围、进程生命周期、受控传输和诊断。它不替业务模块决定需求是否完成。

本地执行统一由 Multica daemon 负责（进程归属 Desktop → Align Host → `multica daemon`，随 Host 启停），Run 的权威仍在 Host。最终装配、来源与分批计划见[产品与技术架构总纲](../project/architecture.md)；当前实现与目标分开验收。

## 1. 进程与项目归属

| 组成                      | 保存的身份与职责                           |
| ----------------------- | ---------------------------------- |
| HostCore                | 管理项目实例、共享运行时探测和最近项目                |
| ProjectHost             | 一个仓库的工作数据、运行存储和已启用能力               |
| RealHost                | 一个客户端当前选择的项目，转发到对应 ProjectHost     |
| Electron main / preload | 窗口、系统设置与受控 IPC，不将 Node 能力直接交给正文或预览 |
| supervisor / RPC        | 本机进程发现、连接、协议和退出处理                  |

同仓库由同一个活动项目实例维护，不同窗口有各自项目选择。窗口退出和项目执行结束是不同事件。实现入口见
[HostCore](../../packages/real-host/src/platform/host-core.ts)、[ProjectHost](../../packages/real-host/src/platform/project-host.ts)
和 [RealHost](../../packages/real-host/src/platform/real-host.ts)。

## 2. 打开与修改项目

打开时识别 `.work/project.yaml`，读当前定义、节点、上下文和工作表；仓库没有 `.work/` 时在模板预览与选择后初始化（默认 work-default，另有 research）；已有项目沿用原定义，显式来源不匹配拒绝。`.work/` 是唯一格式：Agent 在 `agents.yaml`，共同理解在 `understanding/`，批注在 `annotations.yaml`，画布在 `canvas/`，决定在 `decisions/<节点>.md`。旧 `.align/` 布局已经移除，没有兼容路径。

界面经 store → IPC Host → preload/main
→ 本机 RPC 发起请求。保存绑定发起时的项目范围；路径相同不表示是同一份文件。异步读写不能在窗口切换项目后改为操作新的仓库，范围不匹配时明确拒绝并保留草稿。

文件读写及后续能力必须绑定所属项目、对象和请求，不依赖一个可变的“当前项目”去决定已经排队的副作用。并发打开项目以该客户端最新发起的选择为准，迟到结果不得重新选中旧项目或覆盖桌面最近项目记录；关闭后的请求不得复活会话。HostCore 关闭时等待已开始的项目打开操作收尾，再释放其资源。

CLI 已知当前 Git 仓库但没有匹配连接时应明确拒绝，不因只发现另一个项目就把命令发送过去。RPC 解码保留跨数据块的 UTF-8 字节；IPC 和开发 HTTP 流分别传递正常结束、失败与主动取消，已收到的事件不因后续失败而丢失。

`dispatch`、`say`、`proposeTree` 的可选 `TurnOptions`（`model` / `effort`）由 renderer → preload → main → Host 完整透传；省略选项时沿用 Host 默认行为。选项仅作用于本轮，不写回 Agent 默认配置，调用结果与失败继续由 Host 决定。

一个 Host 方法在传输链上出现三次：RPC 的 `CALL_METHODS`（同时服务开发浏览器桥）、主进程 IPC 白名单，以及渲染进程代理返回的对象。三者必须暴露同一个方法面：代理不提供会被 IPC 拒绝的方法，IPC 不放行 Host 未服务的方法，Host 服务的方法在打包应用里可达。preload 是通用转发，不再维护第四份清单。`Host` 的成员都是可选的，漏写一处仍然类型检查通过，界面会把缺失读成“这个 Host 不支持”，因此这条不变量由测试保证而不是人工核对——见 [host-surface.test.ts](../../apps/desktop/src/host-surface.test.ts)。共同理解曾因此在开发浏览器可用、在桌面应用静默失效，记录见 `issue-desktop-host-surface-gap`。

开发浏览器桥只监听 loopback，启动时为该进程生成临时 capability，并限制准确的 UI Origin、Host 和既有 RPC 方法白名单。通过脚本输出的带 fragment 授权链接进入；客户端用 Authorization 请求和 fetch SSE 传递授权，不将其写进项目配置。UI 端口改变时以 `--origin` 指定实际开发地址。没有 token 的旧链接不再建立连接；正式桌面继续使用受控 IPC，不依赖该开发桥。

## 3. 文件、图片与预览权限

登记文档通过受限文件入口读写，原图通过注册附件入口读取并核对路径和内容。项目根、运行状态目录与预览资源范围分别管理，不能为显示图片开放任意文件读取。

内置组件场景只使用随产品发行的代码与演示状态，已有实现，本轮核对真实窗口效果。项目任意 HTML 或运行页面需要独立宿主、导航限制及受限消息协议；不注入管理 token、preload 或主界面 store。普通主窗口的 sandbox 并不自动保证嵌入预览安全。

Host 状态默认在 `~/.align`，桌面设置在 Electron
userData。运行数据库、日志、端口、进程与凭据留在仓库外；`.work/` 保存项目事实和必要证据引用。

## 4. 断连与退出

发现和连接成功后才显示服务可用。断连时保留当前资料及未保存内容，重新建立连接后读取事实；不能把旧快照当作新服务状态。

关闭窗口前处理未保存修改，停止 Host 前核对活动执行与待写数据。旧进程替换、协议不兼容和状态迁移失败分别处理，不能因为构建成功就自动声称升级路径可用。

## 5. 当前边界与验收

独立 Host、多项目会话、RPC/IPC、注册内容读写和运行链已接通。静态 HTML、受控 TSX 编译和登记开发服务共用预览宿主；开发服务的 HMR 与后端写交互仍不支持。各环境的实际验证及当前跨端缺陷见现状分析，不以某个历史候选代替当前桌面验收。

应用图标按平台取景，不共用一张母图：macOS 的 ICNS 落在 Apple 的应用图标网格（1024 画布内 824 居中、圆角
185.4），Windows 的 ICO 与 Linux 的 PNG 保持较满的 tile。打包后由包内 ICNS 供 Dock 使用，不用
`app.dock.setIcon` 覆盖——覆盖会在启动瞬间把包内图标换成单张 PNG，用户看到的就是"打开之后大了一圈"；
开发态没有包可读，那里才需要覆盖。

打包时主界面使用受限的 `align-app://app` 协议；正式包忽略开发页环境变量。Host、CLI、MCP、初始化模板和中英文运行提示随包携带，内部 Node 调用使用 Electron 自带运行时；明确配置的资源目录缺失时拒绝初始化，避免留下半份项目。第三方归属随实际 Resources 一起校验。

安装层目前只有 macOS arm64 本地临时签名包（ad-hoc）；没有 Developer ID、公证、应用更新渠道或其它系统的证据，不能写成正式发布。历次本地候选包的源码检查点、ZIP 摘要与包内验收记录见
历史批次日志不随仓库发布；当前整体架构与路线图见[产品与技术架构总纲](../project/architecture.md)。

验证围绕实际窗口：两个项目有同名文件时延迟保存不串仓库；连接中断保留草稿；已登记图片可读、未登记路径被拒绝；更新版 Host 不生成旧目录。安装、恢复和升级另用候选包和对应环境验证。

桌面装配入口见
[sessions.ts](../../apps/desktop/src/main/sessions.ts)、[host-process.ts](../../apps/desktop/src/main/host-process.ts)
与 [preload](../../apps/desktop/src/preload)。

## 6. 尚未提供的平台控制面

- Host 生命周期：版本不匹配时重启/延后、健康读回、重连，以及界面的“退出应用时停止后台服务”开关已有实现；2026-10-11第一批已进入手动启动/停止/重启与有界脱敏日志的集成验收。安全退出经已认证进程RPC由Host同步封住全项目新执行入口并确认空闲，回执写出后Host自行关闭；局部session.runs不能作为全机空闲依据。
- 应用更新：只有 bundled Host 与应用版本的匹配/替换逻辑，没有更新源、渠道、下载、校验、安装/重启与回滚。
- 第三方 MCP 服务登记与 Skills 目录管理属于 Agent 接入模块，见 [runtime.md](runtime.md)。
