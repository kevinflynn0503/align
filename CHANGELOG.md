# Changelog

All notable changes to Align are recorded here. Versions follow [Semantic Versioning](https://semver.org/).

## [0.1.1] - 2026-12-26

### Fixed

- In-app updates: 重启以更新 and ⌘Q no longer do nothing when a page has unsaved changes; a dialog
  in the window's language asks whether to discard them or stay and save.
- In-app updates while tasks run: the app says the tasks keep running on the current background
  service, and replaces that service by itself once they have finished, instead of only at the next
  app restart. Features the old service loads on demand explain the situation instead of failing
  with a missing-module error.
- Running Align from the mounted DMG or another read-only place: the app offers to move itself to
  Applications, and the update status says why updating needs that.
- With automatic updates off, 检查更新 only reports a new version; it downloads when asked and
  installs only through 重启以更新, never on quit.
- A review sent back while its executor was busy now reaches the task's next run (queued pickup,
  manual dispatch or after a restart) exactly once, and the review shows where the reason went.
- Secrets in agent replies and tool output (API keys, tokens, passwords, connection strings) are
  masked in the live run timeline and in what is stored on disk, with the rules of Multica v0.17.4.
- A first launch follows the system language when no language has been chosen; new projects get
  the language the window shows.
- The model field no longer suggests outdated model ids when a CLI reports none.
- Install instructions: the official app is signed and notarized and opens normally; builds are
  Apple Silicon only; in-app updates need the app in Applications.

### Changed

- Agent runtime: Multica daemon v0.17.4 (was 2026-12-08 `49aeaac2`). Brings fixes for ACP agents
  answering questions by themselves, ACP runs that stopped on refusal counting as done, processes
  left behind after a run, Claude background tasks and Codex `persistent` effort. The Host answers
  the daemon's batched heartbeats, so model lists and local Skill/MCP inventories keep arriving, and
  retries a model list that comes back empty.
- Electron 43.10.1 (was 43.2.0), with five months of Chromium and V8 security fixes.

## [0.1.0] - 2026-12-11

First public preview.

### Added

- Desktop app (macOS arm64 tested; Windows x64 installer built but untested).
- Work tree of projects, channels, work items and sub-tasks stored in `.work/`.
- Coordinator agent that proposes work splits with acceptance criteria.
- Parallel task runs in isolated Git worktrees, producing candidate commits for review and merge.
- Runtimes for Claude Code, Codex, DeepSeek Harness, Kiro, Antigravity, OpenCode, Cursor, GitHub
  Copilot, Kimi, Hermes Agent and Pi, all run through the unmodified Multica daemon.
- Built-in role skills and the `align` MCP server, injected per run without touching global CLI
  configuration.
- Registered context documents (Markdown and HTML) with owner, status and verification date.
- Shared board, inbox for agent questions and permission requests, and notes.
- Personal apps and DeepSeek Harness plugin import, pinned to channels.
- Bilingual (Chinese and English) interface, website and documentation.
