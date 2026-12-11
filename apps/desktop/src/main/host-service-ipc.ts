import { ipcMain } from "electron";
import type { HostServiceAction } from "@align/contracts";
import type { HostService } from "./host-service.js";

/** Service calls stay usable while project Host RPC is intentionally stopped. */
export function registerHostServiceIpc(service: HostService, reconnect: () => Promise<void>): void {
  ipcMain.handle("desktop:host-service:status", () => service.status());
  ipcMain.handle("desktop:host-service:log", () => service.log());
  ipcMain.handle("desktop:host-service:control", async (_event, action: unknown) => {
    if (action !== "start" && action !== "stop" && action !== "restart")
      throw new Error("Invalid service action");
    const receipt = await service.control(action as HostServiceAction);
    if (receipt.accepted && action !== "stop") await reconnect();
    return { ...receipt, after: await service.status() };
  });
}
