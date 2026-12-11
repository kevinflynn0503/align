import type { Collection } from "@align/contracts";

/** Every collection an opened project has to announce, `project` aside. */
export const COLLECTIONS: readonly Collection[] = [
  "areas",
  "tasks",
  "agents",
  "people",
  "runs",
  "workspaces",
  "inbox",
  "reviews",
  "tables",
  "annotations",
  "channelPins",
  "board",
  "files",
];
