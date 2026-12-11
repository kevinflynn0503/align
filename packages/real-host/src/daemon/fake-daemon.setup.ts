import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { installFakeDaemon } from "./fake-daemon.fixture.js";

// A project is identified by its real path (/var is /private/var on macOS), so tests make their
// throwaway repositories under the real temp directory too.
process.env.TMPDIR = realpathSync(tmpdir());

// No test ever starts the real agent runtime: every Host gets the fake one.
process.env.ALIGN_RUNTIME_BIN = installFakeDaemon(mkdtempSync(join(tmpdir(), "fake-runtime-")));
