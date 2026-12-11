/*
 * Seed documents for the "shell" (desktop shell), "perf" (performance) and
 * "auth" (ops) channels of the Account Center v2 demo project. Every file
 * exists in Chinese and English.
 */

import { docPage, type Bi, type SeedDocument } from "../seed-html.js";

const t = (zh: string, en: string): Bi => ({ zh, en });

/** Markdown helper: "§" stands for a backtick so the sources stay readable. */
const m = (s: string): string => s.replaceAll("§", "`").trim() + "\n";

const mdDoc = (
  path: string,
  area: string,
  title: Bi,
  zh: string,
  en: string,
  verifiedAt?: string,
): SeedDocument => ({
  path,
  area,
  title,
  content: { zh: m(zh), en: m(en) },
  ...(verifiedAt ? { verifiedAt } : {}),
});

const htmlDoc = (
  path: string,
  area: string,
  title: Bi,
  meta: Bi,
  lead: Bi,
  body: Bi,
  verifiedAt?: string,
): SeedDocument => ({
  path,
  area,
  title,
  content: {
    zh: docPage("zh", meta.zh, title.zh, lead.zh, body.zh),
    en: docPage("en", meta.en, title.en, lead.en, body.en),
  },
  ...(verifiedAt ? { verifiedAt } : {}),
});

const SHELL_STANDARD = mdDoc(
  ".work/standards/shell.md",
  "shell",
  t("桌面外壳开发规范", "Desktop Shell Development Standard"),
  `
# 桌面外壳开发规范

适用范围：账户中心 v2 的 Electron 桌面客户端（main / preload / renderer 三层）。负责人 Bob，频道 shell。

## 1. 进程边界

- main 进程只做系统能力：窗口、菜单、托盘、自动更新、文件与存储。不渲染业务 UI，不持有业务状态。
- preload 是唯一的桥。只通过 §contextBridge.exposeInMainWorld§ 暴露一个 §window.shell§ 对象，不暴露 §ipcRenderer§ 本身。
- renderer 与 Web 端共用同一份业务代码，不得直接引用 Node API。§nodeIntegration§ 恒为 false，§contextIsolation§ 恒为 true，§sandbox§ 恒为 true。
- 外部链接一律用 §shell.openExternal§，且只允许 https 和 mailto 协议。

## 2. IPC 命名与校验

- 通道名格式：§域:动作§，全小写，例如 §window:set-bounds§、§theme:get§、§store:read§。
- 请求/响应用 §ipcMain.handle§ + §invoke§；main 向 renderer 的通知用 §webContents.send§，通道名以 §evt:§ 开头。
- 每个 handler 入口必须用 zod schema 校验参数，校验失败返回 §{ ok: false, code: "E_BAD_ARGS" }§，不抛异常到 renderer。
- 校验 §event.senderFrame.url§，只接受应用自己的 §app://§ 源。
- 通道契约集中登记在 §docs/design/ipc-contract.html§，新增通道必须先改契约再写代码。

## 3. 状态持久化

- 用户数据只写 §app.getPath("userData")§ 下，不写安装目录，不写用户主目录的其他位置。
- 窗口状态是唯一允许 main 进程同步读取的文件（§window-state.json§），因为它必须在首帧之前就绪；其余存储一律异步。
- 写入一律「写临时文件 → fsync → rename」，防止崩溃留下半截文件。
- 每个持久化文件带 §version§ 字段；读到更高版本时只读不写，读到更低版本时走迁移。
- 持久化内容不得包含令牌、密码或会话密钥，这类数据走系统钥匙串（§safeStorage§）。

## 4. 主题 token

- 颜色、间距、圆角、阴影只用设计 token（§--color-*§、§--space-*§），组件内不写字面量。
- 暗色值与亮色值成对定义在同一份 token 文件里，新增 token 缺暗色值视为未完成。
- 首帧主题由 main 进程决定并注入 §BrowserWindow.backgroundColor§，详见主题系统设计。

## 5. 无障碍

- 所有可交互元素可键盘到达，焦点环不得被 §outline: none§ 移除。
- 自定义标题栏的拖拽区之外，按钮必须设置 §-webkit-app-region: no-drag§，并有 §aria-label§。
- 正文与背景对比度 ≥ 4.5:1，大字与图标 ≥ 3:1，亮暗两套都要检查。
- 尊重系统的「减少动态效果」设置，窗口过渡动画在该设置下关闭。

## 6. 测试

- main 侧的纯逻辑（状态迁移、几何计算、schema 校验）写单元测试，不依赖 Electron。
- 关键路径用 Playwright + Electron 做端到端：启动、改变窗口、重启后恢复、切换主题、拒绝非法 IPC 参数。
- 修复缺陷必须带回归用例；窗口状态相关缺陷必须覆盖多显示器场景（用伪造的 §screen§ 模块）。
- CI 在 macOS 与 Windows 上各跑一遍，Linux 仅跑单元测试。

## 7. 评审清单

- [ ] 新增 IPC 通道已登记契约，参数有 schema，返回值有统一错误码
- [ ] 没有新增同步 IPC，没有在首帧前新增同步磁盘读取
- [ ] 持久化文件有版本号、原子写入、损坏回退
- [ ] 颜色全部来自 token，暗色截图已附在 PR 里
- [ ] 键盘可达，对比度已检查
- [ ] 冷启动基线（见性能频道）没有回退超过 5%
- [ ] 回归用例已覆盖本次改动
`,
  `
# Desktop Shell Development Standard

Scope: the Electron desktop client of Account Center v2 (main / preload / renderer). Owner Bob, channel shell.

## 1. Process boundaries

- The main process only provides system capabilities: windows, menus, tray, auto-update, files and storage. It renders no product UI and holds no product state.
- The preload script is the only bridge. It exposes a single §window.shell§ object through §contextBridge.exposeInMainWorld§ and never exposes §ipcRenderer§ itself.
- The renderer shares its product code with the web app and must not touch Node APIs. §nodeIntegration§ is always false, §contextIsolation§ always true, §sandbox§ always true.
- External links go through §shell.openExternal§ and only for the https and mailto protocols.

## 2. IPC naming and validation

- Channel names follow §domain:action§ in lower case, for example §window:set-bounds§, §theme:get§, §store:read§.
- Requests and responses use §ipcMain.handle§ with §invoke§. Notifications from main to renderer use §webContents.send§ on channels prefixed with §evt:§.
- Every handler validates its arguments with a zod schema on entry. A failure returns §{ ok: false, code: "E_BAD_ARGS" }§ and never throws into the renderer.
- Check §event.senderFrame.url§ and accept only the app's own §app://§ origin.
- Channel contracts are registered in §docs/design/ipc-contract.html§. Update the contract before writing the code for a new channel.

## 3. State persistence

- User data is written only under §app.getPath("userData")§: not the install directory and not elsewhere in the home folder.
- Window state is the only file the main process may read synchronously (§window-state.json§), because it must be ready before the first frame. All other storage is asynchronous.
- Writes always follow "write temp file, fsync, rename" so a crash never leaves a half-written file.
- Every persisted file carries a §version§ field. A higher version is read-only; a lower version goes through migration.
- Persisted content never includes tokens, passwords or session keys. Those go to the system keychain (§safeStorage§).

## 4. Theme tokens

- Colours, spacing, radii and shadows come from design tokens (§--color-*§, §--space-*§). Components contain no literals.
- Dark and light values are defined in pairs in the same token file. A new token without a dark value is not done.
- The main process decides the first-frame theme and passes it to §BrowserWindow.backgroundColor§. See the theme system design.

## 5. Accessibility

- Every interactive element is reachable by keyboard. Focus rings are never removed with §outline: none§.
- Outside the drag region of the custom title bar, buttons set §-webkit-app-region: no-drag§ and carry an §aria-label§.
- Body text contrast against its background is at least 4.5:1, large text and icons at least 3:1, checked in both themes.
- Respect the system "reduce motion" setting: window transitions are disabled under it.

## 6. Testing

- Pure logic in main (state migration, geometry, schema validation) has unit tests that do not depend on Electron.
- Critical paths have end-to-end tests with Playwright and Electron: launch, resize, restore after restart, theme switch, rejection of invalid IPC arguments.
- Every bug fix ships a regression test. Window-state bugs must cover multi-display cases using a fake §screen§ module.
- CI runs on macOS and Windows; Linux runs unit tests only.

## 7. Review checklist

- [ ] New IPC channels are in the contract, arguments have schemas, results use the shared error codes
- [ ] No new synchronous IPC and no new synchronous disk read before the first frame
- [ ] Persisted files have a version, atomic writes and corruption fallback
- [ ] All colours come from tokens and dark screenshots are attached to the PR
- [ ] Keyboard reachable, contrast checked
- [ ] Cold-start baseline (see the performance channel) has not regressed by more than 5%
- [ ] Regression tests cover this change
`,
);

const WINDOW_STATE = htmlDoc(
  "docs/design/window-state.html",
  "shell",
  t("窗口状态架构设计", "Window State Architecture"),
  t("桌面外壳 · 2026-11-09 · 负责人 Bob", "Desktop shell · 2026-11-09 · Owner Bob"),
  t(
    "窗口的位置、大小、最大化和所在显示器在重启后必须原样恢复，并且在首帧之前就绪，不能出现先闪一下再跳位置的情况。",
    "Window position, size, maximised state and display must come back exactly after a restart, and be ready before the first frame, with no flash at the default position followed by a jump.",
  ),
  t(
    `
<h2>1. 目标与非目标</h2>
<ul>
<li>目标：重启后窗口几何与上次关闭时一致；显示器变化时落在可见区域；写入不影响交互性能。</li>
<li>非目标：不记录标签页或页面内的滚动位置（属于渲染进程的会话恢复，另行设计）；不做云端同步。</li>
</ul>

<h2>2. 数据流</h2>
<div class="flow">
<span class="box">窗口事件<br/>move / resize / maximize</span><span class="arrow">→</span>
<span class="box">main：WindowStateStore<br/>内存快照 + 防抖</span><span class="arrow">→</span>
<span class="box">原子写入<br/>window-state.json</span>
</div>
<div class="flow">
<span class="box">启动：同步读取<br/>window-state.json</span><span class="arrow">→</span>
<span class="box">校验 + 修正<br/>显示器匹配</span><span class="arrow">→</span>
<span class="box">new BrowserWindow(bounds, backgroundColor)</span><span class="arrow">→</span>
<span class="box">ready-to-show 后显示</span>
</div>
<p>renderer 不参与读写。需要读取窗口状态时（例如设置页展示「记住窗口位置」开关）通过 <code>window:get-state</code> 获取只读副本。</p>

<h2>3. 文件与 schema</h2>
<p>路径：<code>userData/window-state.json</code>。这是唯一允许 main 在首帧前同步读取的文件，体积固定在 1 KB 以内，同步读取实测 &lt; 1 ms。</p>
<table>
<tr><th>字段</th><th>类型</th><th>说明</th></tr>
<tr><td>version</td><td>number</td><td>当前为 2，迁移依据</td></tr>
<tr><td>bounds</td><td>{x, y, width, height}</td><td>非最大化时的普通窗口几何，单位为 DIP</td></tr>
<tr><td>maximized</td><td>boolean</td><td>关闭时是否最大化；恢复时先设置 bounds 再最大化</td></tr>
<tr><td>fullscreen</td><td>boolean</td><td>macOS 原生全屏，Windows 上忽略</td></tr>
<tr><td>display</td><td>{id, bounds, scaleFactor}</td><td>关闭时所在显示器的快照，用于匹配与缩放换算</td></tr>
<tr><td>sidebarWidth</td><td>number</td><td>侧栏宽度，范围 220–420</td></tr>
<tr><td>savedAt</td><td>string</td><td>ISO 时间，仅用于排查</td></tr>
</table>

<h2>4. 写入节流</h2>
<ul>
<li>move 与 resize 事件在拖动时每秒触发数十次，只更新内存快照，不落盘。</li>
<li>事件静止 500 ms 后写一次（防抖）；连续拖动超过 5 秒时强制每 5 秒写一次，防止崩溃丢失。</li>
<li>最大化、取消最大化、全屏切换立即写入，它们是离散事件。</li>
<li>最大化期间不更新 <code>bounds</code>，只更新 <code>maximized</code>，否则还原时会得到屏幕大小的窗口。</li>
<li>应用退出（<code>before-quit</code>）强制同步写一次，保证最后状态落盘。</li>
<li>写入采用临时文件加 rename，失败时保留旧文件并记录日志，不弹窗。</li>
</ul>

<h2>5. 多显示器恢复</h2>
<table>
<tr><th>场景</th><th>处理</th></tr>
<tr><td>显示器仍在，位置相同</td><td>直接使用保存的 bounds</td></tr>
<tr><td>显示器仍在，分辨率或缩放变化</td><td>按 display.bounds 与当前 workArea 的比例换算位置，宽高限制在 workArea 内</td></tr>
<tr><td>原显示器已拔掉</td><td>落到主显示器，居中，保持上次宽高（不超过 workArea 的 90%）</td></tr>
<tr><td>bounds 与任何显示器的交集小于 120×80 DIP</td><td>视为不可见，按「原显示器已拔掉」处理</td></tr>
<tr><td>标题栏顶部在 workArea 之外</td><td>下移到 workArea 顶部，保证标题栏可拖动</td></tr>
<tr><td>跨显示器缩放不同（Retina 与普通屏）</td><td>以保存时的 scaleFactor 换算为 DIP 后再放置，避免窗口变成一半大小</td></tr>
</table>

<h2>6. 迁移</h2>
<table>
<tr><th>版本</th><th>变化</th><th>迁移规则</th></tr>
<tr><td>1</td><td>只有 x / y / width / height</td><td>补 maximized=false，display 取包含窗口中心的显示器，sidebarWidth 取默认 280</td></tr>
<tr><td>2</td><td>增加 display、fullscreen、sidebarWidth</td><td>当前版本</td></tr>
</table>
<p>迁移在内存中完成，成功后立即以新版本写回。读到的版本高于当前版本（用户回退了安装包）时，只读使用已知字段，不覆盖写入。</p>

<h2>7. 失败情形</h2>
<table>
<tr><th>情形</th><th>表现</th><th>处理</th></tr>
<tr><td>文件不存在（首次启动）</td><td>无状态</td><td>使用默认 1280×800，居中于主显示器</td></tr>
<tr><td>JSON 损坏 / 字段类型错误</td><td>解析失败</td><td>改名为 <code>window-state.corrupt-时间戳.json</code> 留存，使用默认值，写日志</td></tr>
<tr><td>磁盘已满 / 无写权限</td><td>写入失败</td><td>保留内存状态，下次事件重试；连续失败 3 次后停止重试并上报一次</td></tr>
<tr><td>数值异常（NaN、负宽度、超大值）</td><td>校验失败</td><td>该字段回退默认值，其余字段保留</td></tr>
<tr><td>两个实例同时运行</td><td>相互覆盖</td><td>单实例锁，第二个实例聚焦已有窗口后退出</td></tr>
</table>

<div class="callout">与暗色首帧的关系：窗口几何与首帧背景色在同一次同步读取中取得，不新增磁盘读取。主题决策见《主题系统设计》。</div>

<h2>8. 验收标准</h2>
<ul>
<li>正常关闭后重启，窗口位置、大小、最大化状态与关闭前一致，误差为 0 像素。</li>
<li>强制结束进程后重启，位置与最后一次稳定状态的差异不超过 5 秒内的拖动。</li>
<li>拔掉外接显示器后重启，窗口完整出现在主显示器内，标题栏可拖动。</li>
<li>损坏文件不会导致启动失败，并留有可排查的备份。</li>
<li>同步读取与校验在 M1 上耗时 &lt; 2 ms，不增加冷启动基线。</li>
<li>端到端用例覆盖：首次启动、单屏恢复、双屏恢复、拔屏、v1 迁移、文件损坏。</li>
</ul>
`,
    `
<h2>1. Goals and non-goals</h2>
<ul>
<li>Goals: after a restart the window geometry matches the last close; when displays change the window lands in a visible area; writes never hurt interaction performance.</li>
<li>Non-goals: tabs and in-page scroll positions (renderer session restore, designed separately) and cloud sync.</li>
</ul>

<h2>2. Data flow</h2>
<div class="flow">
<span class="box">Window events<br/>move / resize / maximize</span><span class="arrow">→</span>
<span class="box">main: WindowStateStore<br/>in-memory snapshot + debounce</span><span class="arrow">→</span>
<span class="box">Atomic write<br/>window-state.json</span>
</div>
<div class="flow">
<span class="box">Launch: synchronous read of<br/>window-state.json</span><span class="arrow">→</span>
<span class="box">Validate + correct<br/>display matching</span><span class="arrow">→</span>
<span class="box">new BrowserWindow(bounds, backgroundColor)</span><span class="arrow">→</span>
<span class="box">Show after ready-to-show</span>
</div>
<p>The renderer takes no part in reading or writing. When it needs the state (for example the "remember window position" switch in settings) it gets a read-only copy through <code>window:get-state</code>.</p>

<h2>3. File and schema</h2>
<p>Path: <code>userData/window-state.json</code>. It is the only file main may read synchronously before the first frame. It stays under 1 KB, and the synchronous read measures under 1 ms.</p>
<table>
<tr><th>Field</th><th>Type</th><th>Notes</th></tr>
<tr><td>version</td><td>number</td><td>Currently 2; drives migration</td></tr>
<tr><td>bounds</td><td>{x, y, width, height}</td><td>Normal (non-maximised) geometry in DIP</td></tr>
<tr><td>maximized</td><td>boolean</td><td>Whether the window was maximised at close; restore sets bounds first, then maximises</td></tr>
<tr><td>fullscreen</td><td>boolean</td><td>Native macOS full screen; ignored on Windows</td></tr>
<tr><td>display</td><td>{id, bounds, scaleFactor}</td><td>Snapshot of the display at close, used for matching and scale conversion</td></tr>
<tr><td>sidebarWidth</td><td>number</td><td>Sidebar width, range 220-420</td></tr>
<tr><td>savedAt</td><td>string</td><td>ISO time, for troubleshooting only</td></tr>
</table>

<h2>4. Write throttling</h2>
<ul>
<li>move and resize fire dozens of times a second while dragging. They only update the in-memory snapshot and never touch disk.</li>
<li>One write happens 500 ms after events stop (debounce). During a drag longer than 5 seconds, a write is forced every 5 seconds so a crash loses little.</li>
<li>Maximise, unmaximise and full-screen toggles write immediately because they are discrete events.</li>
<li>While maximised, <code>bounds</code> is not updated, only <code>maximized</code>; otherwise restoring would produce a screen-sized window.</li>
<li>On <code>before-quit</code> one forced synchronous write guarantees the final state is on disk.</li>
<li>Writes use a temp file plus rename. On failure the old file is kept and the error is logged, with no dialog.</li>
</ul>

<h2>5. Multi-display recovery</h2>
<table>
<tr><th>Scenario</th><th>Handling</th></tr>
<tr><td>Display present, same position</td><td>Use the saved bounds as they are</td></tr>
<tr><td>Display present, resolution or scale changed</td><td>Scale the position by the ratio of display.bounds to the current workArea; clamp width and height to the workArea</td></tr>
<tr><td>Original display unplugged</td><td>Move to the primary display, centred, keep the last size (at most 90% of the workArea)</td></tr>
<tr><td>Bounds intersect any display by less than 120x80 DIP</td><td>Treated as not visible; handled like an unplugged display</td></tr>
<tr><td>Top of the title bar is outside the workArea</td><td>Move down to the top of the workArea so the title bar can be dragged</td></tr>
<tr><td>Displays with different scale (Retina and standard)</td><td>Convert to DIP with the saved scaleFactor before placing, so the window does not come back at half size</td></tr>
</table>

<h2>6. Migration</h2>
<table>
<tr><th>Version</th><th>Change</th><th>Migration rule</th></tr>
<tr><td>1</td><td>Only x / y / width / height</td><td>Add maximized=false, take the display containing the window centre, sidebarWidth defaults to 280</td></tr>
<tr><td>2</td><td>Adds display, fullscreen, sidebarWidth</td><td>Current version</td></tr>
</table>
<p>Migration runs in memory and writes back the new version immediately on success. A file with a higher version (the user rolled back the app) is used read-only for known fields and is never overwritten.</p>

<h2>7. Failure cases</h2>
<table>
<tr><th>Case</th><th>Symptom</th><th>Handling</th></tr>
<tr><td>File missing (first launch)</td><td>No state</td><td>Default 1280x800, centred on the primary display</td></tr>
<tr><td>Corrupt JSON / wrong field types</td><td>Parse failure</td><td>Rename to <code>window-state.corrupt-timestamp.json</code>, use defaults, log it</td></tr>
<tr><td>Disk full / no write permission</td><td>Write fails</td><td>Keep the in-memory state and retry on the next event; after 3 consecutive failures stop retrying and report once</td></tr>
<tr><td>Bad numbers (NaN, negative width, huge values)</td><td>Validation fails</td><td>That field falls back to its default; others are kept</td></tr>
<tr><td>Two instances running</td><td>They overwrite each other</td><td>Single-instance lock; the second instance focuses the existing window and exits</td></tr>
</table>

<div class="callout">Relation to the dark first frame: window geometry and first-frame background colour come from the same synchronous read, so no extra disk read is added. See the Theme System Design for the theme decision.</div>

<h2>8. Acceptance criteria</h2>
<ul>
<li>After a normal close and restart, position, size and maximised state match exactly, with a 0 px difference.</li>
<li>After killing the process and restarting, the position differs from the last stable state by at most the last 5 seconds of dragging.</li>
<li>After unplugging an external display and restarting, the window appears fully on the primary display and its title bar is draggable.</li>
<li>A corrupt file never blocks startup and leaves a backup to investigate.</li>
<li>The synchronous read and validation take under 2 ms on M1 and do not add to the cold-start baseline.</li>
<li>End-to-end tests cover: first launch, single-display restore, dual-display restore, unplugging a display, v1 migration, corrupt file.</li>
</ul>
`,
  ),
  "2026-11-26",
);

const THEME_SYSTEM = htmlDoc(
  "docs/design/theme-system.html",
  "shell",
  t("主题系统设计", "Theme System Design"),
  t("桌面外壳 · 2026-11-12 · 负责人 Bob", "Desktop shell · 2026-11-12 · Owner Bob"),
  t(
    "统一亮色、暗色和跟随系统三种模式，并保证暗色用户启动时第一帧就是暗色，彻底消除约 200 ms 的白屏闪烁。",
    "One system for light, dark and follow-system modes, with the first frame already dark for dark-theme users, removing the roughly 200 ms white flash.",
  ),
  t(
    `
<h2>1. 问题</h2>
<p>当前主题由 renderer 在首屏脚本里读取偏好后切换，窗口本身以白色背景创建。暗色用户每次启动都会看到约 200 ms 的白色，之后才变暗。问题出在「谁来决定第一帧」：必须由 main 进程在创建窗口前决定。</p>

<h2>2. Token 分层</h2>
<table>
<tr><th>层</th><th>职责</th><th>示例</th><th>可否在组件中使用</th></tr>
<tr><td>原始 token（primitive）</td><td>调色板，只有数值，没有语义</td><td><code>--gray-900</code>、<code>--blue-500</code></td><td>否</td></tr>
<tr><td>语义 token（semantic）</td><td>按用途命名，亮暗各一套取值</td><td><code>--color-bg</code>、<code>--color-text</code>、<code>--color-border</code></td><td>是</td></tr>
<tr><td>组件 token（component）</td><td>仅在语义不足以表达时引入</td><td><code>--sidebar-bg</code>、<code>--titlebar-bg</code></td><td>仅限所属组件</td></tr>
<tr><td>系统 token（system）</td><td>由 main 注入，决定窗口层面表现</td><td><code>backgroundColor</code>、<code>titleBarOverlay</code></td><td>否，main 专用</td></tr>
</table>
<p>语义 token 在同一个文件里成对定义：<code>:root</code> 为亮色，<code>[data-theme="dark"]</code> 为暗色。新增语义 token 缺任何一套取值，lint 阶段直接失败。</p>

<h2>3. 亮 / 暗 / 跟随系统 的解析流程</h2>
<div class="flow">
<span class="box">用户偏好<br/>light / dark / system</span><span class="arrow">→</span>
<span class="box">system？读取<br/>nativeTheme.shouldUseDarkColors</span><span class="arrow">→</span>
<span class="box">resolved = light | dark</span><span class="arrow">→</span>
<span class="box">main 写入 nativeTheme.themeSource<br/>并广播 evt:theme-changed</span><span class="arrow">→</span>
<span class="box">renderer 设置 data-theme</span>
</div>
<ul>
<li>偏好保存在 <code>userData/preferences.json</code> 的 <code>theme</code> 字段，取值 light / dark / system，默认 system。</li>
<li>解析只在 main 做，renderer 只接收结果；Web 端没有 main，使用 <code>prefers-color-scheme</code> 与 localStorage 的等价逻辑。</li>
<li>选择 system 时监听 <code>nativeTheme.on("updated")</code>，系统切换后 200 ms 内全部窗口同步。</li>
</ul>

<h2>4. 首帧策略</h2>
<table>
<tr><th>步骤</th><th>做法</th><th>耗时预算</th></tr>
<tr><td>1</td><td>main 在 <code>app.whenReady</code> 之前同步读取 preferences.json 中的 theme（与 window-state.json 同一时机，体积小于 1 KB）</td><td>&lt; 1 ms</td></tr>
<tr><td>2</td><td>解析出 resolved 主题，设置 <code>nativeTheme.themeSource</code></td><td>&lt; 1 ms</td></tr>
<tr><td>3</td><td>创建窗口时传入与 <code>--color-bg</code> 一致的 <code>backgroundColor</code>（亮 #ffffff，暗 #17181b）</td><td>0</td></tr>
<tr><td>4</td><td>通过 <code>webPreferences.additionalArguments</code> 把 resolved 传给 preload，preload 在文档创建时立即写 <code>data-theme</code>，早于任何样式计算</td><td>0</td></tr>
<tr><td>5</td><td>窗口保持隐藏直到 <code>ready-to-show</code>，再显示</td><td>—</td></tr>
</table>
<div class="callout">backgroundColor 的值必须与语义 token 的 --color-bg 保持一致。构建时用脚本从 token 文件生成一份 JSON 给 main 引用，避免两处手写不同步。</div>

<h2>5. 对比度检查</h2>
<ul>
<li>语义 token 的「文字 / 背景」配对写在 <code>contrast.config.json</code> 中，CI 对亮暗两套都计算 WCAG 对比度。</li>
<li>正文配对 ≥ 4.5:1，大字、图标、边框 ≥ 3:1，不达标则构建失败。</li>
<li>暗色不是简单反色：背景用 #17181b 而不是纯黑，主文字用 #e8e9ec 而不是纯白，避免高亮度反差带来的眩光。</li>
<li>每次改动 token，CI 产出亮暗两套组件截图作为评审附件。</li>
</ul>

<h2>6. 推进计划</h2>
<table>
<tr><th>阶段</th><th>内容</th><th>时间</th></tr>
<tr><td>1</td><td>语义 token 成对化，lint 规则上线，去除组件内字面量颜色</td><td>2026-11 下旬</td></tr>
<tr><td>2</td><td>main 首帧决策、preload 注入、backgroundColor 生成脚本</td><td>2026-12 上旬</td></tr>
<tr><td>3</td><td>跟随系统实时切换，设置页三态开关</td><td>2026-12 中旬</td></tr>
<tr><td>4</td><td>灰度 10%，观察首帧白屏的采样指标（见下），无异常后全量</td><td>2026-12 下旬</td></tr>
</table>
<p>白屏指标：用 <code>did-finish-load</code> 之前首次绘制的像素采样，统计暗色用户中首帧亮度大于阈值的比例，目标为 0。</p>

<h2>7. 验收标准</h2>
<ul>
<li>暗色或跟随系统且系统为暗色时，启动录屏逐帧检查，任何一帧都不出现白色背景。</li>
<li>系统外观切换后，全部窗口在 200 ms 内一致更新，没有混合主题的中间状态。</li>
<li>所有语义 token 亮暗成对，对比度检查通过。</li>
<li>首帧决策不增加冷启动耗时（M1 上与基线差异 &lt; 5 ms）。</li>
</ul>
`,
    `
<h2>1. Problem</h2>
<p>Today the renderer reads the preference in its first-screen script and then switches theme, while the window itself is created with a white background. Dark-theme users see about 200 ms of white on every launch before the UI darkens. The root cause is who decides the first frame: it has to be the main process, before the window is created.</p>

<h2>2. Token layers</h2>
<table>
<tr><th>Layer</th><th>Responsibility</th><th>Examples</th><th>Usable in components</th></tr>
<tr><td>Primitive</td><td>The palette: values only, no meaning</td><td><code>--gray-900</code>, <code>--blue-500</code></td><td>No</td></tr>
<tr><td>Semantic</td><td>Named by purpose, with a light and a dark value</td><td><code>--color-bg</code>, <code>--color-text</code>, <code>--color-border</code></td><td>Yes</td></tr>
<tr><td>Component</td><td>Introduced only when semantic tokens are not enough</td><td><code>--sidebar-bg</code>, <code>--titlebar-bg</code></td><td>Owning component only</td></tr>
<tr><td>System</td><td>Injected by main; controls window-level appearance</td><td><code>backgroundColor</code>, <code>titleBarOverlay</code></td><td>No, main only</td></tr>
</table>
<p>Semantic tokens are defined in pairs in one file: <code>:root</code> for light and <code>[data-theme="dark"]</code> for dark. A new semantic token missing either value fails lint.</p>

<h2>3. Resolving light / dark / system</h2>
<div class="flow">
<span class="box">User preference<br/>light / dark / system</span><span class="arrow">→</span>
<span class="box">system? read<br/>nativeTheme.shouldUseDarkColors</span><span class="arrow">→</span>
<span class="box">resolved = light | dark</span><span class="arrow">→</span>
<span class="box">main sets nativeTheme.themeSource<br/>and broadcasts evt:theme-changed</span><span class="arrow">→</span>
<span class="box">renderer sets data-theme</span>
</div>
<ul>
<li>The preference lives in the <code>theme</code> field of <code>userData/preferences.json</code> with values light / dark / system, default system.</li>
<li>Resolution happens only in main and the renderer only receives the result. The web app has no main process and uses the equivalent logic with <code>prefers-color-scheme</code> and localStorage.</li>
<li>With system selected, main listens to <code>nativeTheme.on("updated")</code> and every window syncs within 200 ms of a system change.</li>
</ul>

<h2>4. First-frame strategy</h2>
<table>
<tr><th>Step</th><th>What happens</th><th>Time budget</th></tr>
<tr><td>1</td><td>Before <code>app.whenReady</code>, main synchronously reads the theme from preferences.json (same moment as window-state.json, under 1 KB)</td><td>&lt; 1 ms</td></tr>
<tr><td>2</td><td>Resolve the theme and set <code>nativeTheme.themeSource</code></td><td>&lt; 1 ms</td></tr>
<tr><td>3</td><td>Create the window with a <code>backgroundColor</code> equal to <code>--color-bg</code> (light #ffffff, dark #17181b)</td><td>0</td></tr>
<tr><td>4</td><td>Pass the resolved theme to preload through <code>webPreferences.additionalArguments</code>; preload writes <code>data-theme</code> as soon as the document is created, before any style calculation</td><td>0</td></tr>
<tr><td>5</td><td>Keep the window hidden until <code>ready-to-show</code>, then show it</td><td>-</td></tr>
</table>
<div class="callout">The backgroundColor value must match the semantic token --color-bg. A build script generates a JSON file from the token file for main to import, so the two are never hand-edited out of sync.</div>

<h2>5. Contrast checks</h2>
<ul>
<li>Text and background pairs of the semantic tokens are listed in <code>contrast.config.json</code>, and CI computes WCAG contrast for both themes.</li>
<li>Body text pairs need at least 4.5:1; large text, icons and borders at least 3:1. Anything lower fails the build.</li>
<li>Dark is not a plain inversion: the background is #17181b rather than pure black and primary text is #e8e9ec rather than pure white, avoiding glare from extreme contrast.</li>
<li>Every token change makes CI attach light and dark component screenshots for review.</li>
</ul>

<h2>6. Rollout</h2>
<table>
<tr><th>Phase</th><th>Content</th><th>When</th></tr>
<tr><td>1</td><td>Pair up semantic tokens, ship the lint rule, remove literal colours from components</td><td>Late Nov 2026</td></tr>
<tr><td>2</td><td>Main-process first-frame decision, preload injection, backgroundColor generation script</td><td>Early Dec 2026</td></tr>
<tr><td>3</td><td>Live follow-system switching, three-state switch in settings</td><td>Mid Dec 2026</td></tr>
<tr><td>4</td><td>10% staged rollout watching the white-flash metric (below); full release if clean</td><td>Late Dec 2026</td></tr>
</table>
<p>White-flash metric: sample pixels of the first paint before <code>did-finish-load</code> and report the share of dark-theme users whose first-frame luminance exceeds a threshold. The target is 0.</p>

<h2>7. Acceptance criteria</h2>
<ul>
<li>With dark selected, or system selected and the OS dark, a frame-by-frame screen recording of launch shows no white frame.</li>
<li>After an OS appearance change every window updates within 200 ms, with no mixed-theme intermediate state.</li>
<li>All semantic tokens come in light and dark pairs and pass the contrast check.</li>
<li>The first-frame decision adds nothing to cold start (under 5 ms difference from baseline on M1).</li>
</ul>
`,
  ),
  "2026-12-03",
);

const IPC_CONTRACT = htmlDoc(
  "docs/design/ipc-contract.html",
  "shell",
  t("IPC 通道约定", "IPC Channel Contract"),
  t("桌面外壳 · 2026-11-14 · 负责人 Bob", "Desktop shell · 2026-11-14 · Owner Bob"),
  t(
    "renderer 与 main 之间的全部通道、载荷、校验与错误码。新增或修改通道必须先更新本文，再写实现。",
    "Every channel between renderer and main, with payloads, validation and error codes. Update this document before implementing any new or changed channel.",
  ),
  t(
    `
<h2>1. 通用约定</h2>
<ul>
<li>命名：<code>域:动作</code>，小写加连字符。请求响应用 <code>invoke</code>，主进程通知以 <code>evt:</code> 开头。</li>
<li>所有响应统一为 <code>{ ok: true, data }</code> 或 <code>{ ok: false, code, message }</code>，不向 renderer 抛异常。</li>
<li>载荷必须可被结构化克隆，禁止传函数、类实例、DOM 对象。单次载荷不超过 256 KB。</li>
<li>禁止同步 IPC（<code>sendSync</code>），除首帧前 main 内部的同步读取之外没有例外。</li>
</ul>

<h2>2. 通道表</h2>
<table>
<tr><th>通道</th><th>方向</th><th>载荷</th><th>校验</th><th>返回 / 说明</th></tr>
<tr><td><code>window:get-state</code></td><td>R → M</td><td>无</td><td>无参数</td><td>只读窗口状态副本</td></tr>
<tr><td><code>window:set-bounds</code></td><td>R → M</td><td>{x?, y?, width, height}</td><td>整数；width 480–7680，height 320–4320</td><td>实际生效的 bounds（可能被修正）</td></tr>
<tr><td><code>window:minimize / maximize / close</code></td><td>R → M</td><td>无</td><td>无参数</td><td>自定义标题栏按钮使用</td></tr>
<tr><td><code>theme:get</code></td><td>R → M</td><td>无</td><td>无参数</td><td>{preference, resolved}</td></tr>
<tr><td><code>theme:set</code></td><td>R → M</td><td>{preference}</td><td>枚举 light / dark / system</td><td>写入偏好并广播 evt:theme-changed</td></tr>
<tr><td><code>evt:theme-changed</code></td><td>M → R</td><td>{resolved}</td><td>main 构造，renderer 不信任之外的字段</td><td>主题变化通知</td></tr>
<tr><td><code>store:read</code></td><td>R → M</td><td>{key}</td><td>key 必须在白名单内，长度 ≤ 64</td><td>异步读取偏好或缓存，不含令牌</td></tr>
<tr><td><code>store:write</code></td><td>R → M</td><td>{key, value}</td><td>白名单 key；value 为 JSON，≤ 64 KB</td><td>原子写入，返回 {savedAt}</td></tr>
<tr><td><code>auth:get-token</code></td><td>R → M</td><td>无</td><td>仅接受主窗口 frame</td><td>从 safeStorage 解密返回，令牌不落盘明文</td></tr>
<tr><td><code>shell:open-external</code></td><td>R → M</td><td>{url}</td><td>协议仅 https / mailto，主机不在拒绝列表</td><td>用系统默认应用打开</td></tr>
<tr><td><code>update:check</code></td><td>R → M</td><td>无</td><td>无参数</td><td>{available, version?}</td></tr>
<tr><td><code>evt:update-ready</code></td><td>M → R</td><td>{version}</td><td>main 构造</td><td>提示用户重启安装</td></tr>
</table>

<h2>3. 校验规则</h2>
<ul>
<li>每个 handler 的第一行是 <code>schema.safeParse(args)</code>，失败返回 <code>E_BAD_ARGS</code>，并记录通道名与失败字段（不记录值）。</li>
<li>字符串一律限制长度，数字一律限制范围，对象一律使用 <code>strict()</code>，拒绝多余字段。</li>
<li>文件路径不由 renderer 提供。需要读写文件时，renderer 只能传白名单 key，路径由 main 拼接。</li>
</ul>
<table>
<tr><th>错误码</th><th>含义</th><th>renderer 处理</th></tr>
<tr><td>E_BAD_ARGS</td><td>参数未通过校验</td><td>视为程序错误，上报</td></tr>
<tr><td>E_FORBIDDEN</td><td>调用来源不被允许</td><td>忽略并上报</td></tr>
<tr><td>E_NOT_FOUND</td><td>key 或资源不存在</td><td>使用默认值</td></tr>
<tr><td>E_IO</td><td>磁盘读写失败</td><td>提示稍后重试</td></tr>
<tr><td>E_RATE_LIMIT</td><td>调用过于频繁</td><td>退避重试</td></tr>
</table>

<h2>4. 安全规则</h2>
<ul>
<li>preload 只暴露白名单方法，不暴露通用的 <code>invoke(channel, ...)</code>，renderer 无法自行拼出通道名。</li>
<li>每次调用校验 <code>event.senderFrame.url</code> 属于 <code>app://</code>；子 iframe 与外部页面一律 <code>E_FORBIDDEN</code>。</li>
<li>令牌类通道只对主窗口开放，且结果不进入日志和崩溃报告。</li>
<li>渲染进程加载远程内容时（帮助中心）使用独立的无 preload 窗口，不共享上述通道。</li>
<li>通道限速：每个通道每个 frame 每秒最多 50 次，<code>window:set-bounds</code> 最多 20 次。</li>
</ul>

<h2>5. 示例</h2>
<p>preload 暴露（节选）：</p>
<pre>contextBridge.exposeInMainWorld("shell", {
  theme: {
    get: () =&gt; ipcRenderer.invoke("theme:get"),
    set: (preference) =&gt; ipcRenderer.invoke("theme:set", { preference }),
    onChanged: (cb) =&gt; {
      const h = (_e, p) =&gt; cb(p.resolved);
      ipcRenderer.on("evt:theme-changed", h);
      return () =&gt; ipcRenderer.off("evt:theme-changed", h);
    },
  },
});</pre>
<p>main 处理（节选）：</p>
<pre>const ThemeSet = z.object({ preference: z.enum(["light", "dark", "system"]) }).strict();

ipcMain.handle("theme:set", async (event, args) =&gt; {
  if (!isAppFrame(event.senderFrame)) return fail("E_FORBIDDEN");
  const parsed = ThemeSet.safeParse(args);
  if (!parsed.success) return fail("E_BAD_ARGS");
  await prefs.write("theme", parsed.data.preference);
  broadcast("evt:theme-changed", { resolved: resolveTheme(parsed.data.preference) });
  return ok({});
});</pre>
<p>renderer 使用：</p>
<pre>const off = window.shell.theme.onChanged((resolved) =&gt; {
  document.documentElement.dataset.theme = resolved;
});</pre>

<h2>6. 变更流程</h2>
<ul>
<li>新增通道：先在本文增加一行（方向、载荷、校验、说明），评审通过后再写代码。</li>
<li>修改载荷：保持向后兼容一个版本，字段先增后删。</li>
<li>每个通道至少有一条合法调用和一条非法参数的测试。</li>
</ul>
`,
    `
<h2>1. General conventions</h2>
<ul>
<li>Naming: <code>domain:action</code> in lower case with hyphens. Request and response use <code>invoke</code>; main-to-renderer notifications start with <code>evt:</code>.</li>
<li>Every response is <code>{ ok: true, data }</code> or <code>{ ok: false, code, message }</code>. Exceptions are never thrown into the renderer.</li>
<li>Payloads must be structured-cloneable: no functions, class instances or DOM objects. A single payload is at most 256 KB.</li>
<li>Synchronous IPC (<code>sendSync</code>) is forbidden. The only exception is main's own synchronous read before the first frame.</li>
</ul>

<h2>2. Channels</h2>
<table>
<tr><th>Channel</th><th>Direction</th><th>Payload</th><th>Validation</th><th>Returns / notes</th></tr>
<tr><td><code>window:get-state</code></td><td>R → M</td><td>none</td><td>No arguments</td><td>Read-only copy of window state</td></tr>
<tr><td><code>window:set-bounds</code></td><td>R → M</td><td>{x?, y?, width, height}</td><td>Integers; width 480-7680, height 320-4320</td><td>The bounds actually applied (may be corrected)</td></tr>
<tr><td><code>window:minimize / maximize / close</code></td><td>R → M</td><td>none</td><td>No arguments</td><td>Used by the custom title bar buttons</td></tr>
<tr><td><code>theme:get</code></td><td>R → M</td><td>none</td><td>No arguments</td><td>{preference, resolved}</td></tr>
<tr><td><code>theme:set</code></td><td>R → M</td><td>{preference}</td><td>Enum light / dark / system</td><td>Persists the preference and broadcasts evt:theme-changed</td></tr>
<tr><td><code>evt:theme-changed</code></td><td>M → R</td><td>{resolved}</td><td>Built by main; renderer trusts nothing beyond this field</td><td>Theme change notification</td></tr>
<tr><td><code>store:read</code></td><td>R → M</td><td>{key}</td><td>Key must be on the allow-list, length at most 64</td><td>Asynchronous read of preferences or cache, never tokens</td></tr>
<tr><td><code>store:write</code></td><td>R → M</td><td>{key, value}</td><td>Allow-listed key; value is JSON, at most 64 KB</td><td>Atomic write, returns {savedAt}</td></tr>
<tr><td><code>auth:get-token</code></td><td>R → M</td><td>none</td><td>Main window frame only</td><td>Decrypted from safeStorage; tokens never hit disk in plain text</td></tr>
<tr><td><code>shell:open-external</code></td><td>R → M</td><td>{url}</td><td>Only https / mailto, host not on the deny list</td><td>Opens with the system default app</td></tr>
<tr><td><code>update:check</code></td><td>R → M</td><td>none</td><td>No arguments</td><td>{available, version?}</td></tr>
<tr><td><code>evt:update-ready</code></td><td>M → R</td><td>{version}</td><td>Built by main</td><td>Prompts the user to restart and install</td></tr>
</table>

<h2>3. Validation rules</h2>
<ul>
<li>The first line of every handler is <code>schema.safeParse(args)</code>. A failure returns <code>E_BAD_ARGS</code> and logs the channel name and failing field (never the value).</li>
<li>Strings have a length limit, numbers a range, and objects use <code>strict()</code> to reject extra fields.</li>
<li>The renderer never supplies file paths. For file access it passes an allow-listed key and main builds the path.</li>
</ul>
<table>
<tr><th>Error code</th><th>Meaning</th><th>Renderer handling</th></tr>
<tr><td>E_BAD_ARGS</td><td>Arguments failed validation</td><td>Treat as a programming error and report it</td></tr>
<tr><td>E_FORBIDDEN</td><td>Caller is not allowed</td><td>Ignore and report</td></tr>
<tr><td>E_NOT_FOUND</td><td>Key or resource does not exist</td><td>Use the default value</td></tr>
<tr><td>E_IO</td><td>Disk read or write failed</td><td>Ask the user to retry later</td></tr>
<tr><td>E_RATE_LIMIT</td><td>Called too often</td><td>Back off and retry</td></tr>
</table>

<h2>4. Security rules</h2>
<ul>
<li>Preload exposes only allow-listed methods, never a generic <code>invoke(channel, ...)</code>, so the renderer cannot build channel names itself.</li>
<li>Every call checks that <code>event.senderFrame.url</code> belongs to <code>app://</code>. Sub-iframes and external pages always get <code>E_FORBIDDEN</code>.</li>
<li>Token channels are open to the main window only, and their results never reach logs or crash reports.</li>
<li>When the renderer shows remote content (the help centre) it uses a separate window without preload and shares none of these channels.</li>
<li>Rate limit: at most 50 calls per second per channel per frame, and 20 for <code>window:set-bounds</code>.</li>
</ul>

<h2>5. Examples</h2>
<p>Exposed by preload (excerpt):</p>
<pre>contextBridge.exposeInMainWorld("shell", {
  theme: {
    get: () =&gt; ipcRenderer.invoke("theme:get"),
    set: (preference) =&gt; ipcRenderer.invoke("theme:set", { preference }),
    onChanged: (cb) =&gt; {
      const h = (_e, p) =&gt; cb(p.resolved);
      ipcRenderer.on("evt:theme-changed", h);
      return () =&gt; ipcRenderer.off("evt:theme-changed", h);
    },
  },
});</pre>
<p>Handled in main (excerpt):</p>
<pre>const ThemeSet = z.object({ preference: z.enum(["light", "dark", "system"]) }).strict();

ipcMain.handle("theme:set", async (event, args) =&gt; {
  if (!isAppFrame(event.senderFrame)) return fail("E_FORBIDDEN");
  const parsed = ThemeSet.safeParse(args);
  if (!parsed.success) return fail("E_BAD_ARGS");
  await prefs.write("theme", parsed.data.preference);
  broadcast("evt:theme-changed", { resolved: resolveTheme(parsed.data.preference) });
  return ok({});
});</pre>
<p>Used in the renderer:</p>
<pre>const off = window.shell.theme.onChanged((resolved) =&gt; {
  document.documentElement.dataset.theme = resolved;
});</pre>

<h2>6. Change process</h2>
<ul>
<li>New channel: add a row here first (direction, payload, validation, notes) and write code after review.</li>
<li>Changed payload: stay backward compatible for one release, adding fields before removing any.</li>
<li>Every channel has at least one valid-call test and one invalid-argument test.</li>
</ul>
`,
  ),
  "2026-11-28",
);

const PERF_STANDARD = mdDoc(
  ".work/standards/perf.md",
  "perf",
  t("性能频道工作规范", "Performance Channel Working Standard"),
  `
# 性能频道工作规范

适用范围：账户中心 v2 的 Web 与桌面端。覆盖冷启动、大列表渲染、内存与包体积。频道成员 Ada、Bob、Cy。

## 1. 原则

- 没有测量就没有优化。每个性能改动的 PR 必须附前后对比数据。
- 先测、再定预算、再改。预算见 §docs/perf/budget.html§，是唯一的目标来源。
- 用户可感知的指标优先于实验室指标：先看冷启动、首帧、滚动帧率，再看包体积。

## 2. 测量方法

- 基准设备：MacBook Air M1 / 16 GB（主）；Windows 笔记本 i5-1235U / 16 GB（辅）。每次测量前关闭杀毒实时扫描以外的后台应用，接通电源。
- 冷启动定义：从进程创建到主窗口出现首个可交互的账户首页（登录态有效）。起止点用 §performance.mark§ 与 main 进程的 §process.hrtime§ 对齐，不用录屏估算。
- 冷启动前必须清空系统文件缓存（macOS 用 §purge§），并使用新建的 userData 副本，避免上一次运行的缓存影响结果。
- 每个场景至少跑 20 次，丢弃最慢和最快各 2 次，报告均值、p50、p95。只给一次数字的结论不予采信。
- 大列表用固定数据集：10,000 行会话记录（§fixtures/sessions-10k.json§），滚动脚本固定速度，记录帧率与长任务。
- 火焰图用 Chrome DevTools 的 Performance 面板与 §--cpu-prof§ 导出，原始文件存入 §docs/perf/traces/§。

## 3. 预算

- 预算按「指标 × 平台」登记，每项有当前值、目标值、负责人。
- 目标值只在评审会上调整，不在 PR 里顺手改。
- 冷启动目标：M1 ≤ 1.5 s，Windows ≤ 2.2 s。当前 M1 均值 3.4 s。
- 重型库（Mermaid、Excalidraw 等）必须按需加载，不得进入首屏包。

## 4. 回归策略

- CI 每个合入主干的提交跑一次冷启动基准（M1 自托管机器，10 次取中位数）。
- 回退超过 5%：在 PR 上警告，作者需要在 24 小时内说明原因。
- 回退超过 10%：阻止合入，除非性能频道负责人书面豁免，并登记偿还日期。
- 任何豁免都写入频道的预算页，并在下一个发布前复查。
- 发布前跑完整基线（冷启动、热启动、大列表、内存），结果附在发布单上。

## 5. 报告与复盘

- 每次优化落地后更新 §docs/perf/report.html§ 的阶段表，保留历史版本，不覆盖旧数据。
- 估算的收益要标注为「估算」，实测后再改为实测值，并说明差异。
- 线上数据（RUM）与实验室数据不一致时，以线上分位数为准，找出差异原因后再调整实验室方法。

## 6. 评审要点

- [ ] 附了前后对比，样本数与方法符合第 2 节
- [ ] 没有把重型依赖引入首屏
- [ ] 同步磁盘读取与同步 IPC 没有增加
- [ ] 预算页已同步更新
`,
  `
# Performance Channel Working Standard

Scope: the web and desktop clients of Account Center v2, covering cold start, large-list rendering, memory and bundle size. Channel members: Ada, Bob, Cy.

## 1. Principles

- No optimisation without measurement. Every performance PR attaches before-and-after data.
- Measure first, set the budget, then change. Budgets live in §docs/perf/budget.html§, the single source of targets.
- User-perceived metrics come before lab metrics: cold start, first frame and scroll frame rate before bundle size.

## 2. Measurement method

- Reference devices: MacBook Air M1 / 16 GB (primary) and a Windows laptop with an i5-1235U / 16 GB (secondary). Plugged in, with background apps closed other than real-time antivirus scanning.
- Cold start is defined as process creation to the first interactive account home page in the main window with a valid session. The start and end points are aligned with §performance.mark§ and main's §process.hrtime§, never estimated from screen recordings.
- Before each cold-start run, clear the OS file cache (§purge§ on macOS) and use a fresh copy of userData so earlier runs cannot warm the result.
- Run each scenario at least 20 times, drop the 2 slowest and 2 fastest, and report mean, p50 and p95. A conclusion based on one number is not accepted.
- Large lists use a fixed dataset: 10,000 session rows (§fixtures/sessions-10k.json§), a scroll script at fixed speed, recording frame rate and long tasks.
- Flame graphs come from the Chrome DevTools Performance panel and §--cpu-prof§. Raw files are kept in §docs/perf/traces/§.

## 3. Budgets

- Budgets are registered per metric and platform, each with a current value, a target and an owner.
- Targets change only in review meetings, not as a side effect of a PR.
- Cold-start targets: M1 at most 1.5 s, Windows at most 2.2 s. M1 currently averages 3.4 s.
- Heavy libraries (Mermaid, Excalidraw and similar) must load on demand and stay out of the first-screen bundle.

## 4. Regression policy

- CI runs the cold-start benchmark for every commit merged to main (self-hosted M1 runner, median of 10 runs).
- A regression above 5% warns on the PR, and the author explains it within 24 hours.
- A regression above 10% blocks the merge unless the performance channel owner grants a written waiver with a repayment date.
- Every waiver is recorded on the budget page and re-checked before the next release.
- Before a release the full baseline runs (cold start, warm start, large list, memory) and the results are attached to the release ticket.

## 5. Reports and retrospectives

- After each optimisation lands, update the stage table in §docs/perf/report.html§. Keep earlier versions and do not overwrite old data.
- Savings that are estimates are labelled "estimated", then replaced with measured values and the difference explained.
- When field data (RUM) disagrees with lab data, field percentiles win. Find the cause before changing the lab method.

## 6. Review points

- [ ] Before-and-after data attached, with sample size and method matching section 2
- [ ] No heavy dependency pulled into the first screen
- [ ] No new synchronous disk reads or synchronous IPC
- [ ] Budget page updated
`,
);

const PERF_REPORT = htmlDoc(
  "docs/perf/report.html",
  "perf",
  t("冷启动性能报告", "Cold-Start Performance Report"),
  t("性能 · 2026-12-01 · 负责人 Ada", "Performance · 2026-12-01 · Owner Ada"),
  t(
    "桌面端在 M1 上的冷启动均值为 3.4 s，目标 ≤ 1.5 s。本报告拆解各阶段耗时，给出优化项与估算收益。",
    "Desktop cold start averages 3.4 s on M1 against a target of 1.5 s or less. This report breaks down each stage and lists the optimisations with estimated savings.",
  ),
  t(
    `
<div class="grid2">
<div class="kpi"><b>3.4 s</b><span>M1 冷启动均值（目标 ≤ 1.5 s）</span></div>
<div class="kpi"><b>4.1 s</b><span>M1 冷启动 p95</span></div>
<div class="kpi"><b>4.8 s</b><span>Windows i5-1235U 均值（目标 ≤ 2.2 s）</span></div>
<div class="kpi"><b>1.9 s</b><span>需要削减的总量（估算可达成）</span></div>
</div>

<h2>1. 阶段拆解</h2>
<p>从进程创建到账户首页可交互，M1，20 次取均值（去掉最快与最慢各 2 次）。</p>
<table>
<tr><th>阶段</th><th>耗时</th><th>占比</th><th></th></tr>
<tr><td>Electron 运行时启动</td><td>0.45 s</td><td>13%</td><td><div class="bar" style="width:13%"></div></td></tr>
<tr><td>main 进程初始化</td><td>0.60 s</td><td>18%</td><td><div class="bar" style="width:18%"></div></td></tr>
<tr><td>窗口创建与 preload</td><td>0.25 s</td><td>7%</td><td><div class="bar" style="width:7%"></div></td></tr>
<tr><td>renderer 包解析与执行</td><td>1.10 s</td><td>32%</td><td><div class="bar" style="width:32%"></div></td></tr>
<tr><td>首屏数据（会话、资料）</td><td>0.55 s</td><td>16%</td><td><div class="bar" style="width:16%"></div></td></tr>
<tr><td>首次渲染与可交互</td><td>0.45 s</td><td>13%</td><td><div class="bar" style="width:13%"></div></td></tr>
<tr><td><b>合计</b></td><td><b>3.40 s</b></td><td>100%</td><td></td></tr>
</table>

<h2>2. 测量方法</h2>
<ul>
<li>设备：MacBook Air M1 / 16 GB，接电；每次运行前执行 <code>purge</code> 清空文件缓存，并使用全新的 userData 副本。</li>
<li>起点为 main 进程的 <code>process.hrtime</code> 零点，终点为 renderer 在账户首页完成首次布局后发出的 <code>app:interactive</code> 标记，两端经 IPC 对齐时钟。</li>
<li>每个构建运行 20 次，去掉最快与最慢各 2 次后取均值。标准差 0.21 s，p95 为 4.1 s。</li>
<li>登录态有效；网络为办公室千兆网络，接口平均响应 180 ms。</li>
</ul>

<h2>3. 火焰图发现</h2>
<ul>
<li><b>首屏包过大。</b>renderer 主包 1.9 MB（gzip），其中 Mermaid 与 Excalidraw 合计约 820 KB，仅在文档与白板页使用，却随首屏一起解析。解析与执行占 1.10 s，其中这两个库约占 0.55 s。</li>
<li><b>main 进程做了不该在启动路径上做的事。</b>自动更新检查、遥测初始化、托盘菜单构建与崩溃上报注册共计 0.35 s，全部是同步串行执行，且发生在窗口创建之前。</li>
<li><b>首屏数据串行。</b>会话校验完成后才开始拉取用户资料与偏好，两次往返相加 0.55 s；会话令牌在本地已有，两个请求本可并行，并且可在窗口创建期间提前发出。</li>
<li><b>没有 V8 代码缓存。</b>每次冷启动都重新编译主包，编译约占 0.25 s。</li>
<li><b>路由未拆分。</b>设置、安全、设备管理三个非首屏路由的代码也在首屏包里，共约 210 KB。</li>
<li>窗口状态同步读取 0.8 ms，不是瓶颈，保持现状。</li>
</ul>

<h2>4. 优化建议与估算收益</h2>
<table>
<tr><th>#</th><th>建议</th><th>阶段</th><th>估算节省</th><th>负责人</th></tr>
<tr><td>1</td><td>Mermaid、Excalidraw 改为按需加载（动态 import，进入页面时才拉取）</td><td>renderer 包</td><td>0.55 s</td><td>Ada</td></tr>
<tr><td>2</td><td>main 非关键初始化延后到首帧之后（更新检查、遥测、托盘、崩溃上报）</td><td>main 初始化</td><td>0.35 s</td><td>Bob</td></tr>
<tr><td>3</td><td>会话与资料请求并行，并在窗口创建期间由 main 预取</td><td>首屏数据</td><td>0.30 s</td><td>Cy</td></tr>
<tr><td>4</td><td>启用 V8 代码缓存（<code>v8-compile-cache</code>，首次启动后生成）</td><td>renderer 包</td><td>0.25 s</td><td>Bob</td></tr>
<tr><td>5</td><td>按路由拆分，非首屏路由懒加载</td><td>renderer 包</td><td>0.20 s</td><td>Ada</td></tr>
<tr><td>6</td><td>窗口创建与 main 初始化并行（窗口先建，初始化在 ready-to-show 之后）</td><td>窗口创建</td><td>0.15 s</td><td>Bob</td></tr>
<tr><td>7</td><td>首屏只渲染可见区域，非可见卡片延后挂载</td><td>首次渲染</td><td>0.10 s</td><td>Ada</td></tr>
<tr><td colspan="3"><b>合计估算</b></td><td><b>1.90 s</b></td><td>3.4 s → 1.5 s</td></tr>
</table>
<div class="callout">以上均为估算，来自火焰图中对应调用栈的自耗时；优化之间有重叠（例如 1 与 5 都减少解析量），实际节省预计在 1.5–1.9 s 之间。每项落地后以实测值回填本表。</div>

<h2>5. 下一步</h2>
<ul>
<li>第 1、2 项先行（合计估算 0.90 s，改动小、风险低），预计 12 月上旬出灰度包。</li>
<li>第 3、4 项在第一批合入后一周内完成，复测一次完整基线。</li>
<li>第 5–7 项视复测结果决定，如已逼近 1.5 s 则按优先级降低处理。</li>
<li>在 CI 中固定冷启动基准（见性能频道规范），防止优化后回退。</li>
<li>Windows 另测一轮，杀毒软件的实时扫描对启动影响较大，需要单独评估。</li>
</ul>
`,
    `
<div class="grid2">
<div class="kpi"><b>3.4 s</b><span>M1 cold-start mean (target at most 1.5 s)</span></div>
<div class="kpi"><b>4.1 s</b><span>M1 cold-start p95</span></div>
<div class="kpi"><b>4.8 s</b><span>Windows i5-1235U mean (target at most 2.2 s)</span></div>
<div class="kpi"><b>1.9 s</b><span>Total to remove (estimated achievable)</span></div>
</div>

<h2>1. Stage breakdown</h2>
<p>From process creation to an interactive account home page on M1, mean of 20 runs (2 fastest and 2 slowest dropped).</p>
<table>
<tr><th>Stage</th><th>Time</th><th>Share</th><th></th></tr>
<tr><td>Electron runtime start</td><td>0.45 s</td><td>13%</td><td><div class="bar" style="width:13%"></div></td></tr>
<tr><td>Main process initialisation</td><td>0.60 s</td><td>18%</td><td><div class="bar" style="width:18%"></div></td></tr>
<tr><td>Window creation and preload</td><td>0.25 s</td><td>7%</td><td><div class="bar" style="width:7%"></div></td></tr>
<tr><td>Renderer bundle parse and run</td><td>1.10 s</td><td>32%</td><td><div class="bar" style="width:32%"></div></td></tr>
<tr><td>First-screen data (session, profile)</td><td>0.55 s</td><td>16%</td><td><div class="bar" style="width:16%"></div></td></tr>
<tr><td>First render to interactive</td><td>0.45 s</td><td>13%</td><td><div class="bar" style="width:13%"></div></td></tr>
<tr><td><b>Total</b></td><td><b>3.40 s</b></td><td>100%</td><td></td></tr>
</table>

<h2>2. Methodology</h2>
<ul>
<li>Device: MacBook Air M1 / 16 GB on power. Before each run <code>purge</code> clears the file cache and a fresh copy of userData is used.</li>
<li>The start is main's <code>process.hrtime</code> zero point; the end is the <code>app:interactive</code> mark the renderer emits after the first layout of the account home page. The two clocks are aligned over IPC.</li>
<li>Each build runs 20 times; the 2 fastest and 2 slowest are dropped and the rest averaged. Standard deviation is 0.21 s and p95 is 4.1 s.</li>
<li>Valid session; gigabit office network with an average API response of 180 ms.</li>
</ul>

<h2>3. Flame-graph findings</h2>
<ul>
<li><b>The first-screen bundle is too large.</b> The main renderer bundle is 1.9 MB (gzip). Mermaid and Excalidraw account for about 820 KB of it, yet they are used only on the documents and whiteboard pages and are still parsed with the first screen. Parse and run take 1.10 s, of which these two libraries take about 0.55 s.</li>
<li><b>Main does work that does not belong on the startup path.</b> The update check, telemetry init, tray menu and crash-reporter registration take 0.35 s in total, all synchronous and serial, and all before the window is created.</li>
<li><b>First-screen data is serial.</b> User profile and preferences are fetched only after session validation completes. The two round trips add up to 0.55 s. The session token is already local, so both requests can run in parallel and can start while the window is being created.</li>
<li><b>No V8 code cache.</b> Every cold start recompiles the main bundle, which costs about 0.25 s.</li>
<li><b>Routes are not split.</b> Code for settings, security and device management, none of them first-screen routes, ships in the first-screen bundle, about 210 KB.</li>
<li>The synchronous window-state read takes 0.8 ms and is not a bottleneck. It stays as is.</li>
</ul>

<h2>4. Recommendations and estimated savings</h2>
<table>
<tr><th>#</th><th>Recommendation</th><th>Stage</th><th>Estimated saving</th><th>Owner</th></tr>
<tr><td>1</td><td>Load Mermaid and Excalidraw on demand (dynamic import, fetched when the page opens)</td><td>Renderer bundle</td><td>0.55 s</td><td>Ada</td></tr>
<tr><td>2</td><td>Move non-critical main initialisation until after the first frame (update check, telemetry, tray, crash reporter)</td><td>Main init</td><td>0.35 s</td><td>Bob</td></tr>
<tr><td>3</td><td>Run session and profile requests in parallel and prefetch them from main while the window is created</td><td>First-screen data</td><td>0.30 s</td><td>Cy</td></tr>
<tr><td>4</td><td>Enable the V8 code cache (<code>v8-compile-cache</code>, generated after the first launch)</td><td>Renderer bundle</td><td>0.25 s</td><td>Bob</td></tr>
<tr><td>5</td><td>Split by route and lazy-load non-first-screen routes</td><td>Renderer bundle</td><td>0.20 s</td><td>Ada</td></tr>
<tr><td>6</td><td>Create the window in parallel with main initialisation (window first, init after ready-to-show)</td><td>Window creation</td><td>0.15 s</td><td>Bob</td></tr>
<tr><td>7</td><td>Render only the visible area on the first screen and mount off-screen cards later</td><td>First render</td><td>0.10 s</td><td>Ada</td></tr>
<tr><td colspan="3"><b>Estimated total</b></td><td><b>1.90 s</b></td><td>3.4 s → 1.5 s</td></tr>
</table>
<div class="callout">All figures are estimates, taken from the self time of the matching call stacks in the flame graph. The optimisations overlap (items 1 and 5 both reduce parse volume), so the real saving is expected to land between 1.5 and 1.9 s. Each row will be updated with the measured value once it ships.</div>

<h2>5. Next steps</h2>
<ul>
<li>Do items 1 and 2 first (about 0.90 s estimated, small and low-risk) and ship a staged build in early December.</li>
<li>Finish items 3 and 4 within a week of the first batch and re-run the full baseline.</li>
<li>Decide on items 5-7 from the re-measurement; if we are already close to 1.5 s they drop in priority.</li>
<li>Fix the cold-start benchmark in CI (see the performance working standard) so the gains do not regress.</li>
<li>Run a separate Windows round; real-time antivirus scanning affects startup noticeably and needs its own assessment.</li>
</ul>
`,
  ),
  "2026-12-04",
);

const PERF_BUDGET = htmlDoc(
  "docs/perf/budget.html",
  "perf",
  t("性能预算", "Performance Budget"),
  t("性能 · 2026-11-30 · 负责人 Ada", "Performance · 2026-11-30 · Owner Ada"),
  t(
    "每个指标在每个平台上的当前值、目标值、告警阈值与负责人。目标只在评审会上调整。",
    "Current value, target, alert threshold and owner for each metric on each platform. Targets change only in review meetings.",
  ),
  t(
    `
<h2>1. 预算表</h2>
<table>
<tr><th>指标</th><th>平台</th><th>当前</th><th>目标</th><th>状态</th><th>负责人</th></tr>
<tr><td>冷启动（到可交互）</td><td>桌面 · M1</td><td>3.4 s</td><td>≤ 1.5 s</td><td><span class="tag">超标</span></td><td>Ada</td></tr>
<tr><td>冷启动（到可交互）</td><td>桌面 · Windows</td><td>4.8 s</td><td>≤ 2.2 s</td><td><span class="tag">超标</span></td><td>Bob</td></tr>
<tr><td>热启动</td><td>桌面 · M1</td><td>1.1 s</td><td>≤ 0.6 s</td><td><span class="tag">超标</span></td><td>Bob</td></tr>
<tr><td>首帧出现（窗口可见）</td><td>桌面 · M1</td><td>0.9 s</td><td>≤ 0.4 s</td><td><span class="tag">超标</span></td><td>Bob</td></tr>
<tr><td>首屏 JS（gzip）</td><td>Web / 桌面</td><td>1.9 MB</td><td>≤ 0.9 MB</td><td><span class="tag">超标</span></td><td>Ada</td></tr>
<tr><td>LCP</td><td>Web · 4G</td><td>3.1 s</td><td>≤ 2.5 s</td><td><span class="tag">超标</span></td><td>Ada</td></tr>
<tr><td>输入响应 p95（INP）</td><td>Web / 桌面</td><td>96 ms</td><td>≤ 50 ms</td><td><span class="tag">超标</span></td><td>Cy</td></tr>
<tr><td>1 万行列表首次渲染</td><td>Web / 桌面</td><td>820 ms</td><td>≤ 150 ms</td><td><span class="tag">超标</span></td><td>Cy</td></tr>
<tr><td>1 万行列表滚动帧率</td><td>Web / 桌面</td><td>38 fps</td><td>≥ 58 fps</td><td><span class="tag">超标</span></td><td>Cy</td></tr>
<tr><td>空闲内存（renderer）</td><td>桌面 · M1</td><td>210 MB</td><td>≤ 150 MB</td><td><span class="tag">超标</span></td><td>Bob</td></tr>
<tr><td>窗口状态同步读取</td><td>桌面 · M1</td><td>0.8 ms</td><td>≤ 2 ms</td><td><span class="tag">达标</span></td><td>Bob</td></tr>
<tr><td>安装包体积</td><td>桌面 · macOS dmg</td><td>118 MB</td><td>≤ 120 MB</td><td><span class="tag">达标</span></td><td>Bob</td></tr>
</table>

<h2>2. 告警阈值</h2>
<table>
<tr><th>级别</th><th>条件（相对上一次合入主干的基线，或目标值）</th><th>动作</th></tr>
<tr><td>提示</td><td>任一指标回退 3%–5%</td><td>CI 报告中标黄，不阻塞</td></tr>
<tr><td>警告</td><td>回退 &gt; 5%，或达标指标越过目标值</td><td>PR 上评论，作者 24 小时内说明原因</td></tr>
<tr><td>阻塞</td><td>回退 &gt; 10%，或冷启动、首屏 JS 越过目标值 20% 以上</td><td>阻止合入，需要频道负责人书面豁免</td></tr>
<tr><td>线上告警</td><td>线上冷启动 p75 连续两天高于目标 30%</td><td>通知频道，开复盘</td></tr>
</table>

<h2>3. 豁免</h2>
<ul>
<li>豁免必须写明原因、影响指标、偿还日期，登记在本页末尾，不超过一个发布周期。</li>
<li>当前没有有效豁免。</li>
</ul>

<h2>4. 责任划分</h2>
<table>
<tr><th>范围</th><th>负责人</th><th>说明</th></tr>
<tr><td>首屏包体积、LCP、路由拆分</td><td>Ada</td><td>renderer 业务代码与构建配置</td></tr>
<tr><td>冷启动 main 路径、窗口、内存</td><td>Bob</td><td>桌面外壳</td></tr>
<tr><td>列表渲染、输入响应、数据预取</td><td>Cy</td><td>数据层与列表组件</td></tr>
<tr><td>基准机器与 CI 流水线</td><td>Bob</td><td>M1 自托管机器的维护与稳定性</td></tr>
</table>
<div class="callout">预算页每月评审一次。目标调整需要同时给出新的测量数据，并在评审记录里说明原因。</div>
`,
    `
<h2>1. Budget table</h2>
<table>
<tr><th>Metric</th><th>Platform</th><th>Current</th><th>Target</th><th>Status</th><th>Owner</th></tr>
<tr><td>Cold start (to interactive)</td><td>Desktop · M1</td><td>3.4 s</td><td>≤ 1.5 s</td><td><span class="tag">Over</span></td><td>Ada</td></tr>
<tr><td>Cold start (to interactive)</td><td>Desktop · Windows</td><td>4.8 s</td><td>≤ 2.2 s</td><td><span class="tag">Over</span></td><td>Bob</td></tr>
<tr><td>Warm start</td><td>Desktop · M1</td><td>1.1 s</td><td>≤ 0.6 s</td><td><span class="tag">Over</span></td><td>Bob</td></tr>
<tr><td>First frame (window visible)</td><td>Desktop · M1</td><td>0.9 s</td><td>≤ 0.4 s</td><td><span class="tag">Over</span></td><td>Bob</td></tr>
<tr><td>First-screen JS (gzip)</td><td>Web / Desktop</td><td>1.9 MB</td><td>≤ 0.9 MB</td><td><span class="tag">Over</span></td><td>Ada</td></tr>
<tr><td>LCP</td><td>Web · 4G</td><td>3.1 s</td><td>≤ 2.5 s</td><td><span class="tag">Over</span></td><td>Ada</td></tr>
<tr><td>Input response p95 (INP)</td><td>Web / Desktop</td><td>96 ms</td><td>≤ 50 ms</td><td><span class="tag">Over</span></td><td>Cy</td></tr>
<tr><td>10k-row list first render</td><td>Web / Desktop</td><td>820 ms</td><td>≤ 150 ms</td><td><span class="tag">Over</span></td><td>Cy</td></tr>
<tr><td>10k-row list scroll frame rate</td><td>Web / Desktop</td><td>38 fps</td><td>≥ 58 fps</td><td><span class="tag">Over</span></td><td>Cy</td></tr>
<tr><td>Idle memory (renderer)</td><td>Desktop · M1</td><td>210 MB</td><td>≤ 150 MB</td><td><span class="tag">Over</span></td><td>Bob</td></tr>
<tr><td>Synchronous window-state read</td><td>Desktop · M1</td><td>0.8 ms</td><td>≤ 2 ms</td><td><span class="tag">Met</span></td><td>Bob</td></tr>
<tr><td>Installer size</td><td>Desktop · macOS dmg</td><td>118 MB</td><td>≤ 120 MB</td><td><span class="tag">Met</span></td><td>Bob</td></tr>
</table>

<h2>2. Alert thresholds</h2>
<table>
<tr><th>Level</th><th>Condition (against the baseline of the last commit merged to main, or the target)</th><th>Action</th></tr>
<tr><td>Notice</td><td>Any metric regresses 3%-5%</td><td>Highlighted in the CI report, not blocking</td></tr>
<tr><td>Warning</td><td>Regression above 5%, or a metric that met its target crosses it</td><td>Comment on the PR; the author explains within 24 hours</td></tr>
<tr><td>Blocking</td><td>Regression above 10%, or cold start or first-screen JS exceeds target by more than 20%</td><td>Merge blocked; needs a written waiver from the channel owner</td></tr>
<tr><td>Field alert</td><td>Field cold-start p75 stays 30% above target for two days</td><td>Notify the channel and open a retrospective</td></tr>
</table>

<h2>3. Waivers</h2>
<ul>
<li>A waiver states the reason, the affected metric and a repayment date, is recorded at the end of this page, and lasts at most one release cycle.</li>
<li>There are no active waivers.</li>
</ul>

<h2>4. Ownership</h2>
<table>
<tr><th>Scope</th><th>Owner</th><th>Notes</th></tr>
<tr><td>First-screen bundle size, LCP, route splitting</td><td>Ada</td><td>Renderer product code and build configuration</td></tr>
<tr><td>Cold-start main path, window, memory</td><td>Bob</td><td>Desktop shell</td></tr>
<tr><td>List rendering, input response, data prefetch</td><td>Cy</td><td>Data layer and list component</td></tr>
<tr><td>Benchmark machines and CI pipeline</td><td>Bob</td><td>Maintenance and stability of the self-hosted M1 runner</td></tr>
</table>
<div class="callout">The budget page is reviewed monthly. A target change needs new measurements and a stated reason in the review notes.</div>
`,
  ),
  "2026-12-05",
);

const LIST_RENDERING = htmlDoc(
  "docs/perf/list-rendering.html",
  "perf",
  t("大列表渲染方案", "Large-List Rendering Approach"),
  t("性能 · 2026-11-22 · 负责人 Cy", "Performance · 2026-11-22 · Owner Cy"),
  t(
    "登录记录与设备会话列表在重度用户那里可达 1 万行以上。比较几种渲染方案，给出选型与落地范围。",
    "Sign-in history and device-session lists reach more than 10,000 rows for heavy users. This document compares rendering approaches and records the choice and its scope.",
  ),
  t(
    `
<h2>1. 背景</h2>
<ul>
<li>当前列表一次性渲染全部行：1 万行首次渲染 820 ms，滚动 38 fps，DOM 节点超过 8 万个，renderer 内存多 70 MB。</li>
<li>行内容包含时间、设备、地点、状态标签和操作菜单，行高基本固定为 56 px，仅展开详情时变高。</li>
<li>需求：支持键盘导航、跨行选择、Ctrl/Cmd+F 之外的应用内搜索、屏幕阅读器可读。</li>
</ul>

<h2>2. 方案对比</h2>
<table>
<tr><th>方案</th><th>原理</th><th>优点</th><th>缺点</th><th>适配度</th></tr>
<tr><td>A. 全量渲染（现状）</td><td>所有行都在 DOM 中</td><td>实现简单，浏览器原生查找可用</td><td>1 万行时卡顿，内存高</td><td>不适合</td></tr>
<tr><td>B. 分页</td><td>每页 50 行，接口分页</td><td>DOM 小，服务端压力可控</td><td>跨页选择与搜索体验差，用户常抱怨翻页</td><td>仅用于超大数据</td></tr>
<tr><td>C. 固定行高窗口化（react-window）</td><td>只渲染可视区域加缓冲</td><td>体积小（约 6 KB），性能好</td><td>不支持动态行高，展开详情需绕行</td><td>中</td></tr>
<tr><td>D. 动态行高虚拟化（TanStack Virtual）</td><td>估算行高，渲染后测量并校正</td><td>支持展开行，框架无关，可控性高</td><td>需要处理测量抖动，实现稍复杂</td><td>高</td></tr>
<tr><td>E. Canvas 绘制</td><td>整个列表用 canvas 绘制</td><td>帧率最高，行数几乎无上限</td><td>无障碍与文本选择需要自建，交互成本高</td><td>不适合</td></tr>
</table>

<h2>3. 实测结果</h2>
<p>数据集：10,000 行会话记录；M1；每方案 10 次均值；滚动脚本以 3000 px/s 匀速滚动 10 秒。</p>
<table>
<tr><th>方案</th><th>首次渲染</th><th>滚动帧率</th><th>DOM 节点</th><th>内存增量</th></tr>
<tr><td>A. 全量渲染</td><td>820 ms</td><td>38 fps</td><td>82,000</td><td>+70 MB</td></tr>
<tr><td>B. 分页（50 行）</td><td>35 ms</td><td>60 fps</td><td>420</td><td>+3 MB</td></tr>
<tr><td>C. react-window</td><td>48 ms</td><td>59 fps</td><td>620</td><td>+4 MB</td></tr>
<tr><td>D. TanStack Virtual</td><td>64 ms</td><td>58 fps</td><td>650</td><td>+4 MB</td></tr>
<tr><td>E. Canvas</td><td>40 ms</td><td>60 fps</td><td>30</td><td>+9 MB</td></tr>
</table>
<p>展开详情场景（随机展开 200 行）：C 需要额外的重新计算偏移，滚动出现跳动；D 在测量后校正，无可见跳动，滚动帧率保持 57 fps。</p>

<h2>4. 决策</h2>
<div class="callout">采用方案 D（TanStack Virtual），封装为统一的 <code>VirtualList</code> 组件；服务端数据超过 5 万行时，叠加方案 B 的游标分页，每次预取 500 行。</div>
<ul>
<li>选 D 而不是 C：需求中存在展开行，固定行高方案要绕开；两者的性能差距（16 ms、1 fps）在预算内。</li>
<li>不选 E：账户场景里的文字选择、屏幕阅读器与键盘导航是硬需求，canvas 重建这些能力的成本高于收益。</li>
</ul>

<h2>5. 落地要点</h2>
<ul>
<li>估算行高 56 px，overscan 8 行；展开行高度由 ResizeObserver 测量并缓存。</li>
<li>键盘导航：上下键移动焦点，焦点行始终保持在 DOM 中（即使滚出可视区），避免焦点丢失。</li>
<li>无障碍：容器 <code>role="list"</code>，每行带 <code>aria-posinset</code> 与 <code>aria-setsize</code>，屏幕阅读器可读出「第 N 行，共 M 行」。</li>
<li>应用内搜索：在数据层过滤后再虚拟化，不依赖浏览器查找；在列表上方提示「已启用虚拟列表，请使用页内搜索」。</li>
<li>滚动位置：路由往返时恢复 scrollOffset 与已展开的行 ID。</li>
<li>首批接入：登录记录、设备会话、安全事件三个列表；预计 12 月中旬完成。</li>
</ul>

<h2>6. 验收</h2>
<ul>
<li>1 万行首次渲染 ≤ 150 ms，滚动 ≥ 58 fps（见性能预算）。</li>
<li>展开 200 行后滚动无可见跳动。</li>
<li>键盘与屏幕阅读器用例通过；渲染的 DOM 节点不超过 800。</li>
</ul>
`,
    `
<h2>1. Background</h2>
<ul>
<li>The current list renders every row at once: 10,000 rows take 820 ms to render, scroll at 38 fps, create more than 80,000 DOM nodes and add 70 MB to renderer memory.</li>
<li>A row holds a time, device, location, status tags and an action menu. Row height is essentially fixed at 56 px and grows only when details are expanded.</li>
<li>Requirements: keyboard navigation, selection across rows, in-app search that does not depend on Ctrl/Cmd+F, and screen-reader support.</li>
</ul>

<h2>2. Approaches compared</h2>
<table>
<tr><th>Approach</th><th>How it works</th><th>Pros</th><th>Cons</th><th>Fit</th></tr>
<tr><td>A. Render everything (today)</td><td>All rows are in the DOM</td><td>Simple; native browser find works</td><td>Sluggish at 10,000 rows, high memory</td><td>No</td></tr>
<tr><td>B. Pagination</td><td>50 rows per page, paginated API</td><td>Small DOM, server load under control</td><td>Selection across pages and search are poor; users dislike paging</td><td>Only for very large data</td></tr>
<tr><td>C. Fixed-height windowing (react-window)</td><td>Render the viewport plus a buffer</td><td>Small (about 6 KB), fast</td><td>No dynamic heights; expanding details needs workarounds</td><td>Medium</td></tr>
<tr><td>D. Dynamic-height virtualisation (TanStack Virtual)</td><td>Estimate heights, then measure and correct after render</td><td>Supports expanded rows, framework-agnostic, highly controllable</td><td>Must handle measurement jitter; somewhat more complex</td><td>High</td></tr>
<tr><td>E. Canvas drawing</td><td>Draw the whole list on a canvas</td><td>Highest frame rate, nearly unlimited rows</td><td>Accessibility and text selection must be rebuilt; costly interactions</td><td>No</td></tr>
</table>

<h2>3. Measurements</h2>
<p>Dataset: 10,000 session rows; M1; mean of 10 runs per approach; the scroll script scrolls at a constant 3000 px/s for 10 seconds.</p>
<table>
<tr><th>Approach</th><th>First render</th><th>Scroll frame rate</th><th>DOM nodes</th><th>Memory added</th></tr>
<tr><td>A. Render everything</td><td>820 ms</td><td>38 fps</td><td>82,000</td><td>+70 MB</td></tr>
<tr><td>B. Pagination (50 rows)</td><td>35 ms</td><td>60 fps</td><td>420</td><td>+3 MB</td></tr>
<tr><td>C. react-window</td><td>48 ms</td><td>59 fps</td><td>620</td><td>+4 MB</td></tr>
<tr><td>D. TanStack Virtual</td><td>64 ms</td><td>58 fps</td><td>650</td><td>+4 MB</td></tr>
<tr><td>E. Canvas</td><td>40 ms</td><td>60 fps</td><td>30</td><td>+9 MB</td></tr>
</table>
<p>Expanded-row scenario (200 random rows expanded): C needs extra offset recalculation and the scroll jumps; D corrects after measuring, with no visible jump and a scroll rate that holds at 57 fps.</p>

<h2>4. Decision</h2>
<div class="callout">Adopt approach D (TanStack Virtual), wrapped in a shared <code>VirtualList</code> component. When the server data exceeds 50,000 rows, layer cursor pagination from approach B on top, prefetching 500 rows at a time.</div>
<ul>
<li>D over C: expanded rows are a requirement and fixed height would need workarounds. The performance gap (16 ms, 1 fps) is within budget.</li>
<li>Not E: text selection, screen readers and keyboard navigation are hard requirements in the account context, and rebuilding them on canvas costs more than it gains.</li>
</ul>

<h2>5. Implementation notes</h2>
<ul>
<li>Estimated row height 56 px, overscan 8 rows; the height of expanded rows is measured with ResizeObserver and cached.</li>
<li>Keyboard navigation: arrow keys move focus, and the focused row always stays in the DOM (even when scrolled out of view) so focus is never lost.</li>
<li>Accessibility: the container has <code>role="list"</code> and every row carries <code>aria-posinset</code> and <code>aria-setsize</code>, so screen readers announce "row N of M".</li>
<li>In-app search: filter in the data layer before virtualising, with no reliance on browser find; a hint above the list says virtual list is on and to use in-page search.</li>
<li>Scroll position: restore scrollOffset and the IDs of expanded rows when navigating back.</li>
<li>First adopters: sign-in history, device sessions and security events; expected done by mid-December.</li>
</ul>

<h2>6. Acceptance</h2>
<ul>
<li>10,000-row first render at most 150 ms and scrolling at least 58 fps (see the performance budget).</li>
<li>No visible jump when scrolling after expanding 200 rows.</li>
<li>Keyboard and screen-reader cases pass; no more than 800 rendered DOM nodes.</li>
</ul>
`,
  ),
  "2026-12-02",
);

const SMS_GATEWAY = htmlDoc(
  "docs/ops/sms-gateway.html",
  "auth",
  t("国际漫游短信网关监控", "International Roaming SMS Gateway Monitoring"),
  t(
    "登录与账户 · 运维 · 数据截至 2026-12-07 24 小时 · 负责人 登录与账户团队",
    "Sign-in and accounts · Ops · Data for the 24 hours to 2026-12-07 · Owner: Auth team",
  ),
  t(
    "日本运营商（NTT Docomo、SoftBank、KDDI）漫游用户的验证码短信送达率、延迟、失败码与语音回退情况。登录与账户团队每日查看，告警规则见下。",
    "Verification-code SMS delivery, latency, failure codes and voice fallback for roaming users on Japanese carriers (NTT Docomo, SoftBank, KDDI). The auth team reviews this daily; alert rules are below.",
  ),
  t(
    `
<div class="grid2">
<div class="kpi"><b>97.6%</b><span>送达率（目标 ≥ 97%，24 小时）</span></div>
<div class="kpi"><b>6.8 s</b><span>送达延迟 p95（告警线 10 s）</span></div>
<div class="kpi"><b>3.4%</b><span>语音回退率（告警线 6%）</span></div>
<div class="kpi"><b>41,260</b><span>24 小时发送量</span></div>
</div>

<h2>1. 分运营商</h2>
<table>
<tr><th>运营商</th><th>发送量</th><th>送达率</th><th>延迟 p50 / p95</th><th>主要失败码</th><th>语音回退</th><th>状态</th></tr>
<tr><td>NTT Docomo</td><td>18,940</td><td>98.4%</td><td>2.1 s / 5.2 s</td><td>EXPIRED 0.9%，UNDELIV 0.5%</td><td>2.4%</td><td><span class="tag">正常</span></td></tr>
<tr><td>SoftBank</td><td>13,820</td><td>96.5%</td><td>3.0 s / 8.9 s</td><td>REJECTD 1.6%，EXPIRED 1.2%</td><td>4.7%</td><td><span class="tag">关注</span></td></tr>
<tr><td>KDDI (au)</td><td>8,500</td><td>97.9%</td><td>2.4 s / 6.1 s</td><td>UNDELIV 1.1%，EXPIRED 0.7%</td><td>3.2%</td><td><span class="tag">正常</span></td></tr>
</table>
<p>SoftBank 的 REJECTD 主要来自内容过滤：模板中含短链的验证码短信被拒的概率更高，已在跟进模板改写。</p>

<h2>2. 失败码说明</h2>
<table>
<tr><th>失败码</th><th>含义</th><th>常见原因</th><th>处理</th></tr>
<tr><td>DELIVRD</td><td>已送达</td><td>—</td><td>—</td></tr>
<tr><td>EXPIRED</td><td>有效期内未送达</td><td>用户关机、漫游信号弱、运营商排队</td><td>10 秒后提供语音回退入口</td></tr>
<tr><td>UNDELIV</td><td>无法送达</td><td>号码不可达、已停机、未开通国际短信</td><td>提示改用邮箱验证码</td></tr>
<tr><td>REJECTD</td><td>被运营商拒绝</td><td>内容过滤、发送频率过高、模板未报备</td><td>切换备用通道与备用模板</td></tr>
<tr><td>UNKNOWN</td><td>无状态报告</td><td>运营商回执丢失</td><td>按 EXPIRED 处理，计入监控</td></tr>
</table>

<h2>3. 近期事件</h2>
<table>
<tr><th>日期</th><th>运营商</th><th>现象</th><th>原因</th><th>结果</th></tr>
<tr><td>2026-12-05</td><td>SoftBank</td><td>REJECTD 升至 4.2%，持续 90 分钟</td><td>验证码模板含短链被过滤</td><td>改用无链接模板，恢复至 1.6%</td></tr>
<tr><td>2026-11-27</td><td>NTT Docomo</td><td>p95 延迟升至 14 s，持续 40 分钟</td><td>运营商侧排队，通道商确认维护</td><td>自动切换备用通道，回退率短暂升至 7%</td></tr>
<tr><td>2026-11-18</td><td>全部</td><td>重置链接失效，短信请求量激增 3 倍</td><td>见《故障复盘 · 重置链接过期失效》</td><td>已修复，网关限流未触发</td></tr>
<tr><td>2026-11-09</td><td>KDDI</td><td>送达率降至 93%，持续 2 小时</td><td>通道商号段路由错误</td><td>通道商修正，补发语音</td></tr>
</table>

<h2>4. 告警规则</h2>
<table>
<tr><th>规则</th><th>条件</th><th>级别</th><th>通知</th></tr>
<tr><td>送达率下降</td><td>任一运营商 15 分钟送达率 &lt; 95%</td><td>P2</td><td>登录与账户值班群</td></tr>
<tr><td>送达率严重下降</td><td>任一运营商 15 分钟送达率 &lt; 90%，或总体 &lt; 93%</td><td>P1</td><td>值班电话</td></tr>
<tr><td>延迟升高</td><td>任一运营商 p95 &gt; 10 s 持续 10 分钟</td><td>P2</td><td>值班群</td></tr>
<tr><td>语音回退升高</td><td>回退率 &gt; 6% 持续 15 分钟</td><td>P2</td><td>值班群</td></tr>
<tr><td>拒绝率升高</td><td>REJECTD &gt; 3% 持续 10 分钟</td><td>P2</td><td>值班群，并提示检查模板</td></tr>
<tr><td>通道无回执</td><td>5 分钟内无任何状态报告</td><td>P1</td><td>值班电话</td></tr>
</table>

<h2>5. 处置手册</h2>
<ul>
<li><b>1. 确认范围。</b>在监控面板按运营商与失败码拆分，判断是单运营商、单通道还是整体问题。</li>
<li><b>2. 检查通道商状态页与公告。</b>如有运营商维护，记录时间，通知客服准备话术。</li>
<li><b>3. 切换备用通道。</b>在网关配置中将受影响运营商的路由权重切到备用通道，每次调 50%，观察 10 分钟。</li>
<li><b>4. REJECTD 偏高时检查模板。</b>去掉短链与品牌外的特殊字符，启用备用模板；模板变更需通道商备案，当天可用的备用模板见配置页。</li>
<li><b>5. 开启语音回退。</b>将回退等待由 30 秒缩短到 10 秒，并在登录页突出「接听语音验证码」入口。</li>
<li><b>6. 通知用户。</b>状态页发布公告，说明日本漫游用户可使用邮箱验证码登录。</li>
<li><b>7. 恢复与复盘。</b>指标连续 30 分钟恢复到正常范围后逐步回切权重；P1 事件 3 个工作日内出复盘。</li>
</ul>
`,
    `
<div class="grid2">
<div class="kpi"><b>97.6%</b><span>Delivery rate (target at least 97%, 24 h)</span></div>
<div class="kpi"><b>6.8 s</b><span>Delivery latency p95 (alert at 10 s)</span></div>
<div class="kpi"><b>3.4%</b><span>Voice fallback rate (alert at 6%)</span></div>
<div class="kpi"><b>41,260</b><span>Messages sent in 24 hours</span></div>
</div>

<h2>1. By carrier</h2>
<table>
<tr><th>Carrier</th><th>Sent</th><th>Delivery</th><th>Latency p50 / p95</th><th>Main failure codes</th><th>Voice fallback</th><th>Status</th></tr>
<tr><td>NTT Docomo</td><td>18,940</td><td>98.4%</td><td>2.1 s / 5.2 s</td><td>EXPIRED 0.9%, UNDELIV 0.5%</td><td>2.4%</td><td><span class="tag">Healthy</span></td></tr>
<tr><td>SoftBank</td><td>13,820</td><td>96.5%</td><td>3.0 s / 8.9 s</td><td>REJECTD 1.6%, EXPIRED 1.2%</td><td>4.7%</td><td><span class="tag">Watch</span></td></tr>
<tr><td>KDDI (au)</td><td>8,500</td><td>97.9%</td><td>2.4 s / 6.1 s</td><td>UNDELIV 1.1%, EXPIRED 0.7%</td><td>3.2%</td><td><span class="tag">Healthy</span></td></tr>
</table>
<p>SoftBank's REJECTD comes mostly from content filtering: verification messages whose template contains a short link are rejected more often. A template rewrite is in progress.</p>

<h2>2. Failure codes</h2>
<table>
<tr><th>Code</th><th>Meaning</th><th>Common causes</th><th>Handling</th></tr>
<tr><td>DELIVRD</td><td>Delivered</td><td>-</td><td>-</td></tr>
<tr><td>EXPIRED</td><td>Not delivered within validity period</td><td>Phone off, weak roaming signal, carrier queueing</td><td>Offer voice fallback after 10 seconds</td></tr>
<tr><td>UNDELIV</td><td>Undeliverable</td><td>Unreachable number, suspended line, international SMS not enabled</td><td>Suggest email code instead</td></tr>
<tr><td>REJECTD</td><td>Rejected by the carrier</td><td>Content filtering, send rate too high, unregistered template</td><td>Switch to the backup route and backup template</td></tr>
<tr><td>UNKNOWN</td><td>No status report</td><td>Carrier receipt lost</td><td>Treated as EXPIRED and counted in monitoring</td></tr>
</table>

<h2>3. Recent incidents</h2>
<table>
<tr><th>Date</th><th>Carrier</th><th>Symptom</th><th>Cause</th><th>Outcome</th></tr>
<tr><td>2026-12-05</td><td>SoftBank</td><td>REJECTD rose to 4.2% for 90 minutes</td><td>Verification template with a short link was filtered</td><td>Switched to a link-free template; back to 1.6%</td></tr>
<tr><td>2026-11-27</td><td>NTT Docomo</td><td>p95 latency rose to 14 s for 40 minutes</td><td>Carrier-side queueing; the aggregator confirmed maintenance</td><td>Auto-switched to the backup route; fallback briefly hit 7%</td></tr>
<tr><td>2026-11-18</td><td>All</td><td>Reset links failed; SMS requests tripled</td><td>See "Incident Review: Reset Links Expiring Early"</td><td>Fixed; gateway rate limit not triggered</td></tr>
<tr><td>2026-11-09</td><td>KDDI</td><td>Delivery fell to 93% for 2 hours</td><td>Aggregator misrouted a number range</td><td>Aggregator corrected it; voice calls resent</td></tr>
</table>

<h2>4. Alert rules</h2>
<table>
<tr><th>Rule</th><th>Condition</th><th>Level</th><th>Notify</th></tr>
<tr><td>Delivery drop</td><td>Any carrier delivery below 95% over 15 minutes</td><td>P2</td><td>Auth on-call channel</td></tr>
<tr><td>Severe delivery drop</td><td>Any carrier below 90% over 15 minutes, or overall below 93%</td><td>P1</td><td>On-call phone</td></tr>
<tr><td>Latency up</td><td>Any carrier p95 above 10 s for 10 minutes</td><td>P2</td><td>On-call channel</td></tr>
<tr><td>Voice fallback up</td><td>Fallback rate above 6% for 15 minutes</td><td>P2</td><td>On-call channel</td></tr>
<tr><td>Rejections up</td><td>REJECTD above 3% for 10 minutes</td><td>P2</td><td>On-call channel, with a prompt to check templates</td></tr>
<tr><td>Route silent</td><td>No status report at all for 5 minutes</td><td>P1</td><td>On-call phone</td></tr>
</table>

<h2>5. Runbook</h2>
<ul>
<li><b>1. Confirm the scope.</b> Split the dashboard by carrier and failure code to tell a single-carrier, single-route or overall problem.</li>
<li><b>2. Check the aggregator status page and notices.</b> If a carrier is in maintenance, record the time and have support prepare wording.</li>
<li><b>3. Switch to the backup route.</b> In the gateway config move the affected carrier's route weight to the backup, 50% at a time, watching for 10 minutes.</li>
<li><b>4. If REJECTD is high, check the template.</b> Remove short links and special characters beyond the brand name and enable the backup template. Template changes need aggregator registration; the backup templates usable today are on the config page.</li>
<li><b>5. Turn on voice fallback.</b> Shorten the fallback wait from 30 to 10 seconds and highlight the "Receive a voice call" entry on the sign-in page.</li>
<li><b>6. Tell users.</b> Post a status-page notice saying roaming users in Japan can sign in with an email code.</li>
<li><b>7. Recover and review.</b> After metrics stay in the normal range for 30 minutes, shift weights back gradually. A P1 incident gets a review within 3 working days.</li>
</ul>
`,
  ),
  "2026-12-07",
);

const INCIDENT = htmlDoc(
  "docs/ops/incident-2026-11-18.html",
  "auth",
  t("故障复盘 · 重置链接过期失效", "Incident Review: Reset Links Expiring Early"),
  t(
    "登录与账户 · 事故日期 2026-11-18 · 复盘 2026-11-21 · 级别 P1 · 负责人 Ada",
    "Sign-in and accounts · Incident date 2026-11-18 · Review 2026-11-21 · P1 · Owner Ada",
  ),
  t(
    "11 月 18 日上午，部分用户点开密码重置邮件中的链接，页面提示「链接已过期」。持续约 3 小时 10 分钟，影响 1,284 名用户。原因是新部署的东京节点把以 UTC 存储的过期时间当作本地时间解析。",
    "On the morning of 18 November, some users opening the link in a password-reset email saw 'link expired'. It lasted about 3 hours 10 minutes and affected 1,284 users. The cause was a newly deployed Tokyo node parsing an expiry time stored in UTC as local time.",
  ),
  t(
    `
<h2>1. 影响</h2>
<div class="grid2">
<div class="kpi"><b>1,284</b><span>受影响用户</span></div>
<div class="kpi"><b>3 h 10 min</b><span>持续时间</span></div>
<div class="kpi"><b>38%</b><span>期间重置验证失败比例</span></div>
<div class="kpi"><b>3.1×</b><span>期间短信与邮件验证码请求量（用户反复重试）</span></div>
</div>
<ul>
<li>只有链接被路由到东京节点验证的用户受影响，约占重置请求的 38%；其他节点的用户正常。</li>
<li>没有账户被非法访问，没有数据丢失；失败的链接均为「拒绝」而非「放行」。</li>
<li>客服在期间收到 212 个相关工单，日本漫游用户因同时遇到短信延迟，重试次数最多。</li>
</ul>

<h2>2. 时间线（北京时间）</h2>
<table>
<tr><th>时间</th><th>事件</th></tr>
<tr><td>11-17 22:40</td><td>东京节点（ap-northeast-1）上线，服务配置了 <code>TZ=Asia/Tokyo</code>，与其他节点的 UTC 不同</td></tr>
<tr><td>11-18 08:05</td><td>灰度放量到 40% 的重置链接验证流量，路由到东京节点</td></tr>
<tr><td>11-18 08:30</td><td>第一个用户反馈「链接已过期」，客服记录工单</td></tr>
<tr><td>11-18 09:12</td><td>工单累计 30 条，客服升级到登录与账户团队</td></tr>
<tr><td>11-18 09:25</td><td>值班工程师确认是验证失败率升高，定级 P1，拉起事故群</td></tr>
<tr><td>11-18 09:48</td><td>排除前端与缓存，发现失败请求全部集中在东京节点</td></tr>
<tr><td>11-18 10:20</td><td>定位到过期时间解析时区错误：UTC 字符串被按 Asia/Tokyo 解析，等同于提前 9 小时过期</td></tr>
<tr><td>11-18 10:55</td><td>将重置验证流量全部切回其他节点，失败率回落</td></tr>
<tr><td>11-18 11:15</td><td>确认指标恢复，状态页公告关闭，客服向受影响用户补发新链接</td></tr>
<tr><td>11-18 15:30</td><td>发布修复：过期时间统一以 Unix 时间戳存储与比较，东京节点恢复接入</td></tr>
</table>

<h2>3. 根因</h2>
<ul>
<li>重置令牌的 <code>expires_at</code> 字段以不带时区的字符串（例如 <code>2026-11-18 08:20:00</code>）保存，约定为 UTC，但读取代码使用了「本地时区」解析。</li>
<li>其他节点的系统时区恰好是 UTC，所以问题长期隐藏。东京节点的时区为 Asia/Tokyo（UTC+9），同一字符串被解释为早 9 小时，令牌在有效期（30 分钟）内就被判定为过期。</li>
<li>测试环境全部使用 UTC，单元测试里没有覆盖非 UTC 时区，上线检查清单也没有包含时区一致性。</li>
<li>告警只覆盖了整体验证成功率（下降约 15%，低于 20% 的告警线），没有按节点拆分，因此没有第一时间触发。</li>
</ul>

<h2>4. 修复</h2>
<table>
<tr><th>类型</th><th>措施</th><th>状态</th></tr>
<tr><td>止血</td><td>重置验证流量切回 UTC 节点</td><td>完成（11-18 10:55）</td></tr>
<tr><td>根治</td><td>过期时间改为 Unix 时间戳（秒），存储、比较均不涉及时区；旧数据迁移脚本已执行</td><td>完成（11-18 15:30）</td></tr>
<tr><td>补偿</td><td>向受影响的 1,284 名用户补发有效的重置链接，并附致歉说明</td><td>完成（11-19）</td></tr>
</table>

<h2>5. 行动项</h2>
<table>
<tr><th>#</th><th>行动</th><th>负责人</th><th>截止</th><th>状态</th></tr>
<tr><td>1</td><td>所有服务统一固定 <code>TZ=UTC</code>，在部署模板中强制，并在启动时校验</td><td>Bob</td><td>2026-11-25</td><td>完成</td></tr>
<tr><td>2</td><td>单元测试矩阵增加 UTC、Asia/Tokyo、America/Los_Angeles 三个时区</td><td>Cy</td><td>2026-11-27</td><td>完成</td></tr>
<tr><td>3</td><td>告警按节点与区域拆分，重置验证失败率超过 10% 即 P2</td><td>Cy</td><td>2026-12-02</td><td>完成</td></tr>
<tr><td>4</td><td>新节点上线检查清单增加「时区、时钟同步、区域配置一致性」</td><td>Bob</td><td>2026-12-04</td><td>完成</td></tr>
<tr><td>5</td><td>灰度发布放量分级：5% → 20% → 40%，每级观察 30 分钟，并按节点比较指标</td><td>Ada</td><td>2026-12-10</td><td>进行中</td></tr>
<tr><td>6</td><td>重置链接页面区分「已过期」与「验证失败」，失败时提示重新获取而不是简单显示过期</td><td>Ada</td><td>2026-12-12</td><td>进行中</td></tr>
<tr><td>7</td><td>审查其他表中不带时区的时间字段（会话、邀请、验证码）</td><td>Cy</td><td>2026-12-15</td><td>未开始</td></tr>
</table>

<div class="callout">做得好的地方：事故群在定级后 23 分钟内就排除了前端与缓存，并发现了节点分布规律；失败为「拒绝」而非「放行」，没有安全影响。需要改进：告警粒度太粗，从首个工单到定级用了近一小时。</div>
`,
    `
<h2>1. Impact</h2>
<div class="grid2">
<div class="kpi"><b>1,284</b><span>Users affected</span></div>
<div class="kpi"><b>3 h 10 min</b><span>Duration</span></div>
<div class="kpi"><b>38%</b><span>Reset verifications that failed during the window</span></div>
<div class="kpi"><b>3.1×</b><span>SMS and email code requests during the window (users retrying)</span></div>
</div>
<ul>
<li>Only users whose link was verified on the Tokyo node were affected, about 38% of reset requests. Users on other nodes were fine.</li>
<li>No account was accessed illegitimately and no data was lost; the failing links were rejected, never let through.</li>
<li>Support received 212 related tickets. Roaming users in Japan retried the most because they also hit SMS delays.</li>
</ul>

<h2>2. Timeline (Beijing time)</h2>
<table>
<tr><th>Time</th><th>Event</th></tr>
<tr><td>11-17 22:40</td><td>The Tokyo node (ap-northeast-1) goes live with the service configured as <code>TZ=Asia/Tokyo</code>, unlike the UTC of the other nodes</td></tr>
<tr><td>11-18 08:05</td><td>Staged rollout raises reset-link verification traffic to 40%, routed to the Tokyo node</td></tr>
<tr><td>11-18 08:30</td><td>First user reports "link expired"; support logs a ticket</td></tr>
<tr><td>11-18 09:12</td><td>30 tickets accumulated; support escalates to the auth team</td></tr>
<tr><td>11-18 09:25</td><td>The on-call engineer confirms a rise in verification failures, declares P1 and opens the incident channel</td></tr>
<tr><td>11-18 09:48</td><td>Front end and cache ruled out; all failing requests are on the Tokyo node</td></tr>
<tr><td>11-18 10:20</td><td>Root cause found in expiry parsing: a UTC string is parsed as Asia/Tokyo, which expires it 9 hours early</td></tr>
<tr><td>11-18 10:55</td><td>All reset verification traffic switched back to the other nodes; failure rate falls</td></tr>
<tr><td>11-18 11:15</td><td>Metrics confirmed recovered; status-page notice closed; support resends fresh links to affected users</td></tr>
<tr><td>11-18 15:30</td><td>Fix released: expiry stored and compared as a Unix timestamp; the Tokyo node returns to service</td></tr>
</table>

<h2>3. Root cause</h2>
<ul>
<li>The reset token's <code>expires_at</code> was stored as a string without a timezone (for example <code>2026-11-18 08:20:00</code>), meant to be UTC, but the reading code parsed it in the local timezone.</li>
<li>The other nodes happen to run in UTC, so the bug stayed hidden. The Tokyo node runs in Asia/Tokyo (UTC+9), so the same string was read 9 hours early and a token was judged expired well inside its 30-minute validity.</li>
<li>All test environments use UTC, unit tests had no non-UTC timezone case, and the launch checklist did not include timezone consistency.</li>
<li>Alerting covered only overall verification success (down about 15%, below the 20% alert line) and was not split by node, so it did not fire promptly.</li>
</ul>

<h2>4. Fixes</h2>
<table>
<tr><th>Type</th><th>Measure</th><th>Status</th></tr>
<tr><td>Containment</td><td>Reset verification traffic routed back to UTC nodes</td><td>Done (11-18 10:55)</td></tr>
<tr><td>Root fix</td><td>Expiry stored as a Unix timestamp (seconds) so storage and comparison involve no timezone; migration script for old data has run</td><td>Done (11-18 15:30)</td></tr>
<tr><td>Remediation</td><td>Valid reset links resent to the 1,284 affected users with an apology note</td><td>Done (11-19)</td></tr>
</table>

<h2>5. Action items</h2>
<table>
<tr><th>#</th><th>Action</th><th>Owner</th><th>Due</th><th>Status</th></tr>
<tr><td>1</td><td>Pin <code>TZ=UTC</code> on every service, enforce it in the deployment template and verify it at startup</td><td>Bob</td><td>2026-11-25</td><td>Done</td></tr>
<tr><td>2</td><td>Add UTC, Asia/Tokyo and America/Los_Angeles to the unit-test timezone matrix</td><td>Cy</td><td>2026-11-27</td><td>Done</td></tr>
<tr><td>3</td><td>Split alerts by node and region; a reset verification failure rate above 10% is P2</td><td>Cy</td><td>2026-12-02</td><td>Done</td></tr>
<tr><td>4</td><td>Add timezone, clock sync and region configuration consistency to the new-node launch checklist</td><td>Bob</td><td>2026-12-04</td><td>Done</td></tr>
<tr><td>5</td><td>Tier staged rollouts as 5% → 20% → 40%, watching 30 minutes at each step and comparing metrics per node</td><td>Ada</td><td>2026-12-10</td><td>In progress</td></tr>
<tr><td>6</td><td>Make the reset-link page distinguish "expired" from "verification failed" and prompt to request a new link instead of just showing expired</td><td>Ada</td><td>2026-12-12</td><td>In progress</td></tr>
<tr><td>7</td><td>Audit other tables for time fields without a timezone (sessions, invitations, verification codes)</td><td>Cy</td><td>2026-12-15</td><td>Not started</td></tr>
</table>

<div class="callout">What went well: within 23 minutes of declaring the incident the channel had ruled out the front end and cache and found the node pattern, and the failure mode was rejection rather than admission, so there was no security impact. To improve: alerting was too coarse, and it took almost an hour from the first ticket to declaring the incident.</div>
`,
  ),
  "2026-11-21",
);

export const SHELL_PERF_DOCS: readonly SeedDocument[] = [
  SHELL_STANDARD,
  WINDOW_STATE,
  THEME_SYSTEM,
  IPC_CONTRACT,
  PERF_STANDARD,
  PERF_REPORT,
  PERF_BUDGET,
  LIST_RENDERING,
  SMS_GATEWAY,
  INCIDENT,
];
