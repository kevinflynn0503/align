# Review checklist

## Contents

1. Acceptance and scope
2. Correctness
3. Security and isolation
4. Test quality
5. The project's own rules
6. Commonly missed

## 1. Acceptance and scope

- Each acceptance item is backed by real behaviour, not a placeholder, stub or changed wording.
- Changes stay within the channel `paths`; nothing in `.work/`, global configuration or unrelated modules was touched.
- No drive-by refactoring, unrelated formatting or undeclared new dependencies.
- Changes to public interfaces or data formats come with migration or compatibility notes.

## 2. Correctness

- Error paths: behaviour on null values, timeouts, network failure and denied permission.
- Boundaries: empty collections, maximum values, two concurrent triggers, repeated calls.
- Resources: files, processes and subscriptions opened are closed.
- State: whether a mid-way failure leaves something half-finished.

## 3. Security and isolation

- Path traversal, symlink escape, paths or commands assembled from external input.
- Unvalidated cross-process, protocol or IPC input.
- Secrets, tokens or personal data written into code, logs or attachments.
- Concurrent double writes, check-then-use races, lost updates.

## 4. Test quality

- Tests assert behaviour, not implementation text, class names or internal structure.
- New behaviour has tests; a fixed defect has a test that reproduces it.
- No test was deleted, skipped or loosened to get a pass.
- Run results: the command, the pass count, the failures.

## 5. The project's own rules

Read the repository's root rules file (such as `AGENTS.md`) and the channel's recorded decisions, and judge only by those. Where a rule states a hard requirement (visual, naming, test count, directory boundaries), a violation is `blocking` or `minor`, and you cite the rule.

## 6. Commonly missed

- A demo with only the success path and no failure path.
- A check that was already red before the change but is dismissed as "not mine" with no evidence.
- The file list in the summary does not match the actual change.
- A new switch, setting or environment variable has no default or documentation.
