import { connect } from "node:net";

import { type HostInfo, processAlive, readHostInfo } from "../rpc/socket.js";

/** A Host is "running" only when its pid is alive and its socket accepts us. */
export type Discovery =
  { readonly status: "running"; readonly info: HostInfo } | { readonly status: "absent" };

export async function socketReachable(path: string, timeoutMs = 1500): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = connect(path);
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

export async function findHost(stateDir: string): Promise<Discovery> {
  const info = readHostInfo(stateDir);
  if (!info || !processAlive(info.pid)) return { status: "absent" };
  if (!(await socketReachable(info.socket))) return { status: "absent" };
  return { status: "running", info };
}
