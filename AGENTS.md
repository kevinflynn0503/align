# Repository instructions

## Current project workflow

- For project organization, design, context, nodes, delegation and delivery, read
  `.agents/skills/align-workflow/SKILL.md` and follow `.work/README.md`.
- `.work/project.yaml` selects the current definition, node and context files. This project's
  management mode is `files`. `.work/` is the only project format: the Host initialises it for a
  repository that has none, browses it, edits registered Markdown and canvases, and writes node,
  task, requirement, defect, Agent (`agents.yaml`), understanding (`understanding/`), annotation and
  decision (`decisions/<node>.md`) records back to it. Agent execution runs on `.work` tasks; Run
  state stays under `~/.align`. The old `.align/` layout is gone — no compatibility path, no
  migration.
- A local-only `.archive/` (git-ignored, not published) may hold historical reference. Do not
  rewrite, format, or load its contents as current instructions. Old claims of authority or
  completion do not carry forward.
- Project-wide designs live in `.work/project/`, module designs in `.work/modules/`. Update the
  existing owner document instead of adding a new numbered replacement. Keep candidate designs
  distinct from accepted results.

## Product boundary

Align orchestrates external CLI agents that the user has installed and logged into on their own
machine. The Host (`packages/real-host`, run as its own process) drives them through four runtime
kinds: native Claude Code (`stream-json` in/out), native Codex (`app-server` JSON-RPC), generic ACP
(`opencode acp`, `cursor-agent acp`, `copilot --acp`, `kimi acp`,
`hermes acp`, `kiro-cli acp`, …) and one-shot JSONL for batch/read-only turns. Their model loops,
permission modes, session resume and instruction-file reading are used as they are. Do not implement
a model loop, a provider transcript replacement, a whole-repository semantic index, or write into
the user's global CLI configuration (`~/.claude`, `~/.codex`, `~/.config/opencode`); everything the
Host injects goes through per-run directories, argv, environment variables and reversible marker
blocks.

## Reuse Multica first

If Multica already implements something, Align uses Multica's implementation and does not write its
own; Align code is only Align's own business logic. Agent execution runs on the unmodified Multica
daemon (`third_party/multica/<commit>`, built as `align-runtime`), with the Host acting as its server:
CLI discovery, environment, skill/MCP/instruction injection, Codex home, watchdogs, message
batching, worktrees, session resume and process cleanup all come from it. The vendored tree stays
byte-identical to upstream; the only changes are a small build-time patch set
(`third_party/multica/patches/`, recorded in `PATCHES.md`) that removes Multica's brand from
everything a user or an agent can see (binary and directory names, git refs and commit messages,
environment variable names, the runtime brief and chat prompt) and lets Align embed it. Functional
gaps are reported upstream or handled in Align's business layer, never patched. Multica is credited
only in README and NOTICE ("Built on Multica"), as License condition 1c requires. The migration plan
and what is still to be deleted are in `.work/project/kernel-audit.md` §7.

The frontend does not copy Multica's user-interface code (`apps/web`, `apps/desktop`, `packages/views`,
`packages/ui`, or code extracted from them): under Multica License condition 1b that would make Align
a "Multica user interface" that must keep Multica's logo, name and copyright visible. Align's
components stay its own; how data is shaped and presented (joining streamed text fragments, pairing
and grouping tool calls, message types, agent/skill/MCP configuration fields) follows Multica's
rules rather than inventing new ones. Because Align runs Multica's daemon without a Multica UI,
condition 1c applies: keep Multica's notices and state in the user-facing docs that Align is built
on Multica, with a link to https://github.com/multica-ai/multica.

## Clean-sheet rule

Do not read, copy, cherry-pick, or migrate anything from the retired local prototypes (earlier
private working copies of this project that are not part of this repository).

Upstream source reuse requires a verified license, a pinned source revision, original paths and
checksums, a record of changes, and retained attribution. Vendored source belongs under
`third_party/` with its license and origin record; derived files identify their source. Dependencies
must be declared and locked. Do not treat permission to reference a product as permission to copy or
fork it.

## Module boundaries

Split by responsibility, not by line count: a module owns one concern and exposes the smallest
surface the rest needs (high cohesion, low coupling). A long file is a smell worth a look, never a
gate — do not carve a file up, or add a bridge interface that lends out private state, just to get
under a number. There is no line limit in `pnpm verify`.

## Truth and verification

- A watcher or event is a wake-up; use receipt plus snapshot/readback.
- Agent-reported completion is not Work Object completion.
- Release builds run the renderer against the real Host; development and UI tests may use the mock
  Host.
- Do not label Designed behavior as Implemented, Verified, or Released.
- Runtime state and user data must never be written into the repository.

## Tests

The following rules remain in force:

1. Assert behavior, never implementation: no source text, class names, DOM shape, colour/spacing
   literals, or user-facing copy as the thing under test.
2. One `test` ≤ 120 lines; longer means it tests several things.
3. UI tests render for real and interact by role/name (`@testing-library`). `renderToStaticMarkup`
   is only for SSR-safety checks.
4. A test that merely restates the function it covers may be deleted without a justification.
5. Frozen layers (Team authority, control-server, Postgres, update/release) stay out of
   `pnpm verify`.
6. Per batch, test lines added ≤ 0.5 × product lines added.

The seven main-path tests in `packages/ui/src/workbench.test.tsx` are the acceptance gate for UI
work; run them against `MockHost({ tickMs: 0 })`.

## Presentation layer

Data integration preserves the existing UI layout, visual components and interaction patterns. Do
not redesign or simplify screens as part of wiring data unless the user explicitly requests it.

The UI lives in `packages/ui`; the current design is `.work/project/interaction.md` and its module
contract is `.work/modules/ui.md`. Registered context navigation, feedback text/images and work
editing and the built-in UI component preview are connected. Arbitrary HTML and external component
scenes remain incomplete; design documents remain drafts and implementation does not imply full
verification or release. Tokens are declared once in `packages/ui/src/styles.css` (Tutti-style
greys, one purple, pastel tints; Lexend + Geist Mono), each with a dark value under
`html[data-theme="dark"]` — never hard-code a colour in a component, and if a colour must be
computed at runtime use `light-dark()`. Six hard visual rules, enforced by
`tooling/scripts/check-ui-rules.mjs`: no shadows (no `shadow-*` classes, no Mantine `shadow` prop,
no `--shadow-*` tokens); no hover translate/scale; one row height (`--row: 32px`); one border style
(`border-line-1` / `border-line-2`, never a ring used as a border; selection is a tinted background
only — no bars, rings or outlines); every single-line text is `truncate min-w-0`; chips are
`shrink-0 whitespace-nowrap`. The latest user direction (2026-09-09) supersedes the previous task-drawer rule: all work
records open in one centered detail with inline editing and shared property pickers, without a
nested node-edit form. Session/review surfaces are separate from work detail. The target design is
`.work/project/interaction.md`; the current mixed Huabu preview and original views do not yet
satisfy it. One content has one canonical owner and detail. A file backing a module body must
not also become an independent same-content document. Notes have a direct left-navigation entry. Reuse Huabu's interactions while replacing
its duplicate shell, styling and data ownership with Align's. Components are Mantine (behaviour) + Tailwind utilities via
`src/components/primitives.tsx`; icons are Tabler; tables are TanStack Table inside
`src/components/data-grid/`; motion for transitions; copy is Chinese, written inline as
`msg("中文")` — the Chinese sentence is the translation key and `src/lib/i18n.en.ts` holds the
English; `pnpm test:tooling` fails on a sentence without English or an English entry without a
sentence. Screens read and write only through `src/store.tsx` (a facade over `src/store/`), which
adapts the `Host` interface from `packages/contracts` (queries in `src/host/queries.ts`, view-model
mapping in `src/host/vm.ts`); nothing under `src/screens`, `src/drawer` or `src/components` imports
the Host directly. There is one UI, and `pnpm --filter @align/ui dev` against the mock Host is where
design work happens.

## Product flows

`.work/project/flow-audit.md` is the owner of how the product behaves end to end. Before adding or
changing an object or an action a person can take, update its object × action table (entry point,
edit, delete/remove, confirmation, where the window lands after, availability in the guide) and the
window-mode state machine; an empty cell is a gap to close, not to discover later.

- The window mode (no project / guide / workbench) changes only on an explicit action of the person,
  never because project data changed. Switching projects keeps the mode.
- Sidebar, tree and list rows are built from the shared row primitives; trailing actions are hidden
  until hover, keyboard focus or an open menu. No screen hand-writes its own action visibility.
- Choice: every "new"/"create" entry first offers the kinds or templates it can create (plus
  "create by conversation"), with a default; every automatic decision is shown as a
  recommendation the person can change, and every branch can be switched back. Icon-only buttons
  have tooltips.
- Every fact has one source of truth (see the table in flow-audit §5); a second list or a derived
  copy that can disagree with it is a defect.
- Every arrow of the state machine and every filled table cell has a journey test that walks from
  the entry point to where the window lands.
- Automated verification runs on its own temporary Host state directory and never connects to the
  Host a person is using.
- No success toasts: a save, create or delete shows its result in place. Toasts are for errors,
  warnings that need a look, and copy feedback.
- Before reporting UI work as done, run the real-window journeys (`pnpm --filter @align/desktop e2e`,
  Playwright driving the built Electron app) and look at their screenshots; MockHost tests alone
  are not enough.

## Work coordination

- At most five parallel implementation workstreams in one batch.
- A delegated task must not create additional subagents.
- Each batch must finish its end-to-end acceptance gate before dependent work starts.

## Code Review Rules

- Flag a change that treats an Agent report, run exit or watcher event as proof that a task is
  complete. Check the committed work state, not just a notification.
- Flag writes to global CLI settings or data crossing projects after a workspace switch. Host
  operations must stay scoped to the intended project and run.
- Flag PR workflows that execute untrusted changes with write access, deployment secrets or
  signing credentials. Keep publishing separate from PR validation.
