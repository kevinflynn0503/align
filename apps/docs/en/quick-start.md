# Quick start

From install to your first merge in about ten minutes.

## What you need

- A Mac (Apple Silicon). macOS is the only desktop platform verified so far. Windows: coming soon.
- A git repository.
- At least one installed and signed-in AI CLI, such as `claude` or `codex`. You can start without one; see [What works without an agent](#what-works-without-an-agent).

## Install

### macOS (DMG)

1. Download `Align-mac-arm64.dmg` from [Releases](https://github.com/kevinflynn0503/align/releases/latest). Only Apple Silicon (arm64) is built; there is no Intel build.
2. Open the DMG, drag Align to Applications, and launch it from Applications.

::: info Signing and updates
Official releases are signed with a Developer ID and notarized by Apple, so Align opens normally without right-clicking.
In-app updates need Align to be in the Applications folder. Running it from the mounted DMG cannot update.
:::

### Windows

Coming soon.

### Build from source

Requirements:

| Tool | Version |
| --- | --- |
| Node.js | 24.18.x (`engineStrict` is on; other versions fail to install) |
| pnpm | 11.17.0 (`corepack enable` is enough) |
| Go | builds the Multica daemon; the version in `third_party/multica/<commit>/server/go.mod` is authoritative |

```sh
pnpm install

# Desktop dev, with the real Host and your local CLIs
pnpm dev

# Package the macOS DMG; output is in apps/desktop/release/
pnpm --filter @align/desktop package:mac
```

::: warning A local build is not an official release
An app built on your machine with `package:dir` is only ad-hoc signed and not notarized. On first launch macOS may say it cannot verify the developer; right-click Align in Applications, choose Open, and confirm once more.
:::

To look at the UI only, run `pnpm --filter @align/ui dev`. It uses a mock Host and runs no CLI.

## First launch

The first launch opens onboarding with three steps: **Goal and context**, **Connect an agent**, **First work**.

```mermaid
flowchart LR
  A[Open repo] --> B[Write goal]
  B --> C[Pick agent]
  C --> D[First work]
  D --> E[Accept]
  E --> F[Run]
  F --> G[Review]
  G --> H[Merge]
```

### 1. Open a repository

Choose your project folder. Align creates a `.work/` directory in it for the project definition and work records.

### 2. Write a goal

Pick a starting point (build a product or feature, fix a problem, research and decide, run an experiment), then write what you want to finish first in a sentence or two. For example:

> Check the quick-start doc so a new teammate can run the project by following the steps.

### 3. Pick an agent

Align probes the CLIs on this computer and lists the usable ones.

1. Choose an installed CLI.
2. If it is not signed in yet, follow the hint on its card to sign in in a terminal, then switch back to Align. It re-probes automatically.
3. CLIs that are not installed are folded below the list. Expand it to see install commands.

Align uses the CLI's own login. It never reads your password.

### 4. First work

The coordinator (Ada) first reads your repository, read-only. It then proposes one small piece of work that can be completed and checked on its own, with acceptance criteria.

1. Read the proposal. If it looks right, click **Accept and write**. The work is written to `.work/nodes.yaml`.
2. Click **Run**. Align creates an isolated worktree and starts your chosen CLI.
3. If the agent needs a permission or has a question, it shows up in **Needs you**. Answer, and it continues.
4. When the run ends, the task goes to review. Read the diff and the check results.
5. Click **Merge** if it looks good. Or click **Send back** with a reason, and the agent continues on the same branch.

::: tip A person always confirms the merge
Align never merges on its own. When checks fail, the merge button is disabled.
:::

## What works without an agent

You can skip the agent step in onboarding. Without an agent you can still:

- Browse and edit the work tree.
- Edit context documents and add annotations.
- Write notes and manage memories.
- Preview the UI component library.

You cannot ask the coordinator to plan, dispatch tasks or run agents. You can connect one later from the Agents page.

## Next

- Each noun in detail: [Concepts](/en/concepts)
- Feature by feature: [Guides](/en/guides/)
- Connect more CLIs: [Integrations](/en/integrations)
