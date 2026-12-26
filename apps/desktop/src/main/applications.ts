import { app } from "electron";

import { confirmMoveToApplications } from "./prompts.js";

/**
 * A Mac app opened straight from the disk image (or translocated) cannot replace itself. Offer
 * the move once per launch, before any Host starts from that location. "blocked" means updates
 * cannot work this launch; "moved" means this instance is quitting to reopen from /Applications.
 */
export async function offerMoveToApplications(): Promise<"ok" | "moved" | "blocked"> {
  if (process.platform !== "darwin" || !app.isPackaged) return "ok";
  if (process.env.ALIGN_BACKGROUND === "1" || app.isInApplicationsFolder()) return "ok";
  if (!(await confirmMoveToApplications())) return "blocked";
  try {
    return app.moveToApplicationsFolder() ? "moved" : "blocked";
  } catch {
    return "blocked";
  }
}
