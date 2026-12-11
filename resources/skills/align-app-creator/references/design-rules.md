# Visual rules for personal apps

A personal app fills the channel content area and must look like part of the Align interface.

- **No shadows, one thin line**: no `box-shadow`, `drop-shadow` or frosted-glass blur; containers use a 1px solid border and a flat background.
- **Two-theme tokens**: use the tokens the sandbox injects, `--align-bg`, `--align-surface`, `--align-fg`, `--align-muted`, `--align-border`, `--align-accent` and `--align-accent-tint`. They switch between light and dark; do not hard-code one light palette.
- **Compact and overflow-safe**: lay out to the available width and height; clickable rows and inputs share one height of 32px; hover causes no movement or scaling; single-line text is truncated with an ellipsis and labels stay on one line.
- **Selection** is a light tinted background, never a bar, outline or glow.
- **Copy** is plain, standard language in the project's language; buttons name the action ("Save", "Add"), not slogans.
- Empty states say what can be done next; error states say the cause.
