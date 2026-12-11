import { projectStateDir } from "@align/real-host";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Boots the built Electron app against a throwaway git repository and reads
 * the first paint. Proves main → RealHost → preload → ui end to end
 * without a human at the screen. Skipped when `out/` has not been built.
 */
const appDir = join(import.meta.dirname, "..");
const electron = join(appDir, "node_modules", "electron", "cli.js");
const built = existsSync(join(appDir, "out", "main", "index.js"));

describe.skipIf(!built || process.env.CI === "1")("desktop boot", () => {
  it("opens the remembered repository and renders the tasks screen", { timeout: 60_000 }, () => {
    // The Host names a project by its real path (macOS /var is /private/var).
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "align-desktop-smoke-")));
    try {
      const repo = join(dir, "repo");
      const other = join(dir, "other");
      const userData = join(dir, "user-data");
      const stateDir = join(dir, "host-state");
      mkdirSync(userData);
      mkdirSync(repo);
      execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
      writeFileSync(join(repo, "README.md"), "# smoke\n");
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "add", "."], { cwd: repo });
      execFileSync(
        "git",
        ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init"],
        { cwd: repo },
      );
      mkdirSync(other);
      execFileSync("git", ["init", "-q", "-b", "main"], { cwd: other });
      writeFileSync(join(other, "README.md"), "# other\n");
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "add", "."], {
        cwd: other,
      });
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"], {
        cwd: other,
      });
      writeFileSync(join(userData, "last-project.json"), JSON.stringify({ root: repo }));
      // A person who has been here before already chose a front-desk agent.
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(
        join(stateDir, "front-desk.json"),
        JSON.stringify({ runtime: "claude", model: "", effort: "" }),
      );
      const steps = join(dir, "security-check.js");
      writeFileSync(
        steps,
        `const keys = Object.keys(window.alignHost);
let denied = false, diagnostics;
try { await window.alignHost.call("not-an-allowed-host-method", []); } catch { denied = true; }
await window.alignHost.openProjectWindow(${JSON.stringify(other)});
for (let i = 0; i < 40 && diagnostics?.openProjects !== 2; i++) {
  diagnostics = await window.alignHost.call("platformDiagnostics", []);
  await new Promise(resolve => setTimeout(resolve, 50));
}
const security = { hostGlobal: typeof window.host, nodeRequire: typeof window.require, nodeProcess: typeof window.process, hasCredentialKey: keys.some(key => /token|secret|password|authorization/i.test(key)), arbitraryCallDenied: denied, multiWindowScope: diagnostics.openProjects === 2 && diagnostics.project.repoRoot === ${JSON.stringify(repo)} };
document.body.append(Object.assign(document.createElement("p"), { textContent: "SECURITY " + JSON.stringify(security) }));`,
      );

      const out = execFileSync(
        process.execPath,
        [electron, `--user-data-dir=${userData}`, join(appDir, "out", "main", "index.js")],
        {
          env: {
            ...Object.fromEntries(
              Object.entries(process.env).filter(([key]) => !/^ALIGN_.+_BIN$/.test(key)),
            ),
            // Startup probes must not run installed CLIs or their toolchain shims.
            PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
            // The boot path under test is window → preload → ui; the
            // Host runs in this process so the test leaves nothing behind.
            ALIGN_HOST_MODE: "inproc",
            ALIGN_STATE_DIR: stateDir,
            ALIGN_SCREENSHOT: join(dir, "shot.png"),
            ALIGN_SCREENSHOT_DELAY_MS: "1500",
            ALIGN_SCREENSHOT_STEPS: steps,
          },
          timeout: 60_000,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      expect(out).toContain("--- innerText ---");
      expect(out).toContain("repo");
      expect(out).toContain(
        'SECURITY {"hostGlobal":"undefined","nodeRequire":"undefined","nodeProcess":"undefined","hasCredentialKey":false,"arbitraryCallDenied":true,"multiWindowScope":true}',
      );
      expect(existsSync(join(repo, ".work", "project.yaml"))).toBe(true);
      expect(existsSync(join(other, ".work", "project.yaml"))).toBe(true);
      expect(existsSync(join(dir, "shot.png"))).toBe(true);
      expect(existsSync(join(projectStateDir(stateDir, repo), "state.db"))).toBe(true);
    } finally {
      // Helpers can finish writing just after Electron exits. Retry transient
      // filesystem races, while still failing if the directory cannot be removed.
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});
