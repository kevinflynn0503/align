import type { PersonalAppBridgeResponse } from "@align/contracts";
import type { AlignSandboxRequest } from "@align/plugin-kernel";

import type { Store } from "../../store.js";

/**
 * The sandbox's `onBridgeRequest`: every `window.alignApp` call goes to the
 * Host, which checks the manifest permissions and owns storage, work and
 * network. `channelId` is where the app is mounted — the default channel of
 * `readWork` and `createTask`.
 */
export function appBridge(
  personalAppRequest: Store["personalAppRequest"],
  appId: string,
  channelId?: string,
): (request: AlignSandboxRequest) => Promise<PersonalAppBridgeResponse> {
  return (request) =>
    personalAppRequest(
      appId,
      {
        requestId: request.requestId,
        action: request.action,
        ...(request.payload ? { payload: request.payload } : {}),
      },
      channelId ? { channelId } : undefined,
    );
}
