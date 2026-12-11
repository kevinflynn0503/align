import { cp, mkdir } from "node:fs/promises";

await mkdir(new URL("../dist/", import.meta.url), { recursive: true });
await cp(
  new URL("../src/styles.css", import.meta.url),
  new URL("../dist/styles.css", import.meta.url),
);
await mkdir(new URL("../dist/screens/canvas/free/", import.meta.url), { recursive: true });
await cp(
  new URL("../src/screens/canvas/free/prototype.css", import.meta.url),
  new URL("../dist/screens/canvas/free/prototype.css", import.meta.url),
);

// Keep the product mark with the exported Logo component for consumers of the built UI package.
await mkdir(new URL("../dist/components/", import.meta.url), { recursive: true });
await cp(
  new URL("../src/components/align-mark.png", import.meta.url),
  new URL("../dist/components/align-mark.png", import.meta.url),
);
