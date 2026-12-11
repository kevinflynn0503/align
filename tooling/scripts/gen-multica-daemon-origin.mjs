// Regenerates ORIGIN.json for the pinned unmodified Multica daemon copy.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildOrigin, loadDaemonPointer } from "./multica-daemon-source.mjs";

const pointer = await loadDaemonPointer();
const origin = await buildOrigin(pointer);
await writeFile(join(pointer.vendorRoot, "ORIGIN.json"), JSON.stringify(origin, null, 2) + "\n");
console.log(
  "ORIGIN.json:",
  origin.files.length,
  "files,",
  origin.localAdditions.length,
  "additions",
);
