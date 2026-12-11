# Files derived from Multica

Source files outside `third_party/` whose headers cite Multica commit
`00e24a8eded8d79809d877325dcaaa2e4a3aebb7` (adapted behavior, composition
references or derived navigation and ordering intent). They were written
against that upstream commit. Align's single pinned Multica revision is now
`49aeaac259a17c95465cab7f9924a63d52951a42` (`source.json`); its unmodified
copy, with the complete Multica License and NOTICE, is in
`49aeaac259a17c95465cab7f9924a63d52951a42/`. The same license governs these
files; their headers keep the commit they were written against.

These files are governed by the Multica License (Apache License 2.0 plus the
additional conditions in Part I), not Apache-2.0 alone. See `NOTICE`.

Upstream repository: https://github.com/multica-ai/multica

Files (28):

- `packages/contracts/src/onboarding.ts`
- `packages/real-host/src/coordination/mcp/configuration.ts`
- `packages/real-host/src/coordination/prompt.ts`
- `packages/real-host/src/coordination/skill/sources.ts`
- `packages/ui/src/components/mcp/agent-mcp.tsx`
- `packages/ui/src/components/mcp/editor.tsx`
- `packages/ui/src/host/agent-state/activity.ts`
- `packages/ui/src/host/agent-state/presence.ts`
- `packages/ui/src/screens/agents/capabilities.tsx`
- `packages/ui/src/screens/agents/detail.tsx`
- `packages/ui/src/screens/agents/group-row.tsx`
- `packages/ui/src/screens/agents/index.tsx`
- `packages/ui/src/screens/agents/overview.tsx`
- `packages/ui/src/screens/agents/section-layout.tsx`
- `packages/ui/src/screens/agents/sessions.tsx`
- `packages/ui/src/screens/agents/tile.tsx`
- `packages/ui/src/screens/first-run/index.tsx`
- `packages/ui/src/screens/onboarding/index.tsx`
- `packages/ui/src/screens/onboarding/pick-agent.tsx`
- `packages/ui/src/screens/onboarding/step-shell.tsx`
- `packages/ui/src/screens/settings/extensions-mcp.tsx`
- `packages/ui/src/screens/skills/create.tsx`
- `packages/ui/src/screens/skills/detail.tsx`
- `packages/ui/src/screens/skills/file-tree.tsx`
- `packages/ui/src/screens/skills/index.tsx`
- `packages/ui/src/screens/skills/native-skills.tsx`
- `packages/ui/src/screens/skills/skill-card.tsx`
- `packages/ui/src/store/onboarding.ts`
