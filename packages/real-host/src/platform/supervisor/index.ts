import { RpcClient } from "../rpc/client.js";
import { readHostInfo, socketPath } from "../rpc/socket.js";

export { type Discovery, findHost, socketReachable } from "./discover.js";
export { ensureHost, type EnsureHostOptions } from "./spawn.js";
export { decideVersionAction, type VersionAction } from "./version.js";

/** Connects to the Host advertised in `<stateDir>/host.json`. */
export async function connectHost(
  stateDir: string,
  token?: string,
  client = "desktop",
): Promise<RpcClient> {
  const info = readHostInfo(stateDir);
  const secret = token ?? info?.userToken;
  if (!secret) throw new Error(`Host 未在运行 / no Host is advertised in ${stateDir}`);
  return RpcClient.connect(info?.socket ?? socketPath(stateDir), secret, client);
}
