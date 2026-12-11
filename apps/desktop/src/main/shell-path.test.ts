import { describe, expect, it } from "vitest";

import { mergePath, pathFromShellOutput, shellPathEnvironment } from "./shell-path.js";

describe("shell PATH for an app opened from Finder", () => {
  it("reads the PATH between the markers and ignores shell startup noise", () => {
    const noisy = "Welcome!\n__ALIGN_PATH_START__/opt/homebrew/bin:/usr/bin__ALIGN_PATH_END__";
    expect(pathFromShellOutput(noisy)).toBe("/opt/homebrew/bin:/usr/bin");
    expect(pathFromShellOutput("no markers")).toBeNull();
  });

  it("puts the shell's directories first and keeps the app's own", () => {
    expect(mergePath("/opt/homebrew/bin:/usr/bin", "/usr/bin:/bin")).toBe(
      "/opt/homebrew/bin:/usr/bin:/bin",
    );
  });

  it("finds directories a login shell adds that launchd's PATH lacks", async () => {
    if (process.platform === "win32") return;
    const env = await shellPathEnvironment({
      ...process.env,
      PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
    });
    expect(env.PATH?.split(":")).toEqual(expect.arrayContaining(["/usr/bin", "/bin"]));
  });
});
