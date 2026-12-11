---
name: align-ui-kit
description: "Use when the person asks for a component library, UI kit or component previews of this project: find the reusable UI components in the project's own code, make each one renderable on its own, and register it with context_register (kind component) so it appears in Align's UI component library. Not for redesigning components or changing product code."
---

# align-ui-kit

The component library is not bundled with Align. It is whatever components this project has registered: each registered `component` is a `.ts`/`.tsx` source file that Align compiles and renders in an isolated preview, with its source one click away. The sidebar entry "UI component library" appears by itself once one component is registered. You build the library from the project's own code, with the person, in conversation. Write to the person in the project's language (see `align-core`).

## When not to do it

- The person wants a component changed or a new feature built: that is an ordinary task, not library work.
- The project has no UI components (no React): say so and do not register anything.
- Register what exists. Do not invent components, and do not copy another project's components in.

## What a registered component must satisfy

The preview is one esbuild bundle of the registered file, rendered as `createElement(Component)` with **no props**, in a page with only that bundle. So:

- The file is `.ts` or `.tsx`, inside a package whose `package.json` declares `react` and `react-dom` (dependencies or peerDependencies). Every other import must also be declared there. Node built-ins are refused.
- The registered export is a React component that renders by itself with no props. By default the default export; otherwise pass `export` with the named export.
- The project's build config, plugins, scripts and environment are **not** loaded. Plain `.css`, images and fonts imported from the file are bundled; Tailwind classes, CSS-in-JS needing a plugin, path aliases and env variables will not work in the preview.
- The preview has no network or backend. The component must not need a running server, a router, or a global provider it does not create itself.

A component that needs props or providers is not registered as it is. Write a small **preview file** beside it that supplies example props and providers and exports one self-contained component, and register that file instead.

## Procedure

- [ ] 1. **Look at what exists**: `area_get` on the project (and on the channels you work in) shows the registered documents; skip anything already registered (the Host also refuses a path registered twice), then search the repository for reusable UI: shared component folders, design-system packages, Storybook stories (a story's args are a good source of example props). Do not index the whole repository; read the components you will use.
- [ ] 2. **Choose with the person**: propose a short list (usually 5 to 15 of the most reused, self-contained components) with one line each, and let the person add or remove before you write anything. If the person named components, use those.
- [ ] 3. **Make each renderable**: check against the section above. When the component already renders with no props, register it as it is. Otherwise add a `<Name>.preview.tsx` file next to it, exporting a default component with realistic example data. This is a new source file in the repository: say which files you added, and prefer a task for a worker when the change is more than a few files.
- [ ] 4. **Register**: for each, `context_register` with `kind component`, the repo-relative `path` of the file to compile, a plain `title` (the component's name), and `export` only for a named export. Register as `draft` unless the person already agreed to the list, then `adopted`. The Host refuses a path that is not an existing `.ts`/`.tsx` file.
- [ ] 5. **Check**: `area_get` lists every entry you registered. Tell the person to open the UI component library and look at the previews; a component whose preview fails shows the reason (usually an undeclared dependency or a needed provider). Fix those, or `context_archive` an entry that cannot be previewed, after asking.

## Do not

- Do not hand-edit `.work/context.yaml`; registration is only through `context_register`.
- Do not register the same file twice or a file that is not a component (hooks, utilities, tests).
- Do not change a component's behaviour to make its preview work; adapt in the preview file.
