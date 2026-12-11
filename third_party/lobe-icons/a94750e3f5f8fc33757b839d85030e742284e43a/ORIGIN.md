# CLI product marks from Lobe Icons

This is a **community-distributed** source slice from [lobehub/lobe-icons](https://github.com/lobehub/lobe-icons/tree/a94750e3f5f8fc33757b839d85030e742284e43a), fixed at commit `a94750e3f5f8fc33757b839d85030e742284e43a`. The [MIT license](./LICENSE) is retained. [ORIGIN.json](./ORIGIN.json) records the original paths, exact source URLs, SHA-256 hashes, changes and separate official identity checks.

All nine glyphs were rendered and compared with a primary product asset on 2026-09-10. The official reference bytes were inspected in a temporary verification directory; they are not redistributed by this source slice. Their exact asset URLs and SHA-256 hashes are recorded in the manifest.

| Align runtime | Shipped monochrome mark | Official reference inspected |
| --- | --- | --- |
| Codex | OpenAI knot | [OpenAI-published Codex extension](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt), version 26.5903.71938, current published icon |
| Claude Code | Claude starburst | [Claude Code documentation](https://code.claude.com/docs/en/overview), current favicon |
| Cursor | 2D cube | [Cursor brand guidelines](https://cursor.com/brand), official 2D brand lockup |
| OpenCode | Tall rectangular O | [OpenCode brand](https://opencode.ai/brand), pinned official repository standalone logo |
| Gemini CLI | Rounded terminal with > glyph | [Gemini CLI](https://geminicli.com), current favicon |
| Kimi Code | K and separate upper-right dot | [MoonshotAI/kimi-cli](https://github.com/MoonshotAI/kimi-cli), pinned web application icon |
| Hermes | Portrait | [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent), pinned website logo and desktop icon |
| Kiro CLI | Ghost | [Kiro](https://kiro.dev), current SVG favicon |
| Pi | Pixel P and separate vertical bar | [Pi coding-agent press kit](https://pi.dev/press-kit), primary SVG logo |

The old Lobe Codex blossom/terminal glyph is not shipped because the current OpenAI-published extension uses the knot. The dedicated Clawd mascot entry is not shipped because the primary documentation inspected presents the Claude starburst. GitHub Copilot comes from GitHub-owned Octicons with a [separate record](../../octicons/9dc9906e43e131f4b5a65817d2432fa587055003/ORIGIN.md).

The exact source SVGs and upstream identity documents remain unmodified under `source/`. `packages/ui/src/components/cli-mark-paths.ts` extracts only SVG path attributes. `CliMark` retains the view box and fill rules, applies local dimensions and an accessible product name, and uses `currentColor`; it does not draw brand geometry. Known protocol variants share their product identity. Unknown runtime families use a generic terminal icon with their own runtime name.

The source license does not grant trademark ownership or imply vendor endorsement. Its full notice remains in the generated module and is copied to `packages/ui/public/third-party/lobe-icons-LICENSE.txt` for the renderer distribution. No package dependency was added.
