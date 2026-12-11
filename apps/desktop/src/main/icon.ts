import { join } from "node:path";

export interface DesktopIconEnvironment {
  readonly packaged: boolean;
  readonly resourcesPath: string;
  readonly compiledMainDir: string;
}

/** The window and Dock read the same generated PNG that the packager carries. */
export function desktopIconPath(environment: DesktopIconEnvironment): string {
  return environment.packaged
    ? join(environment.resourcesPath, "icon.png")
    : join(environment.compiledMainDir, "../../build/icon.png");
}
