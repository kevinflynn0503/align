/**
 * What the app should do about the Host it found (docs/product/32 §4.4 rule 4).
 * A Host older than the app is replaced, unless replacing it would kill Runs
 * that are still going: then the upgrade waits for them.
 */
export type VersionAction = "ok" | "restart" | "defer" | "not_running";

export function decideVersionAction(
  bundled: string,
  running: string | null,
  liveRuns: number,
): VersionAction {
  if (running === null) return "not_running";
  if (running === bundled) return "ok";
  return liveRuns > 0 ? "defer" : "restart";
}
