import type { SeedDocument } from "../seed-html.js";
import { PROJECT_AUTH_DOCS } from "./project-auth.js";
import { SHELL_PERF_DOCS } from "./shell-perf.js";

/** Every registered document in the demo project, in both languages. */
export const SEED_DOCUMENTS: readonly SeedDocument[] = [...PROJECT_AUTH_DOCS, ...SHELL_PERF_DOCS];
