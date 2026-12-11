# Changelog

All notable changes to Align are recorded here. Versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] - Unreleased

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
