import type {
  AppChannelBinding,
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardPostInput,
  ChannelPin,
  ChannelPinInput,
  GlobalMemoryItem,
  ImportDshPluginResult,
  PersonalAppBridgeContext,
  PersonalAppBridgeRequest,
  PersonalAppBridgeResponse,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
} from "@align/contracts";

import { queryKey } from "../../host/context.js";
import { msg } from "../../lib/i18n.js";
import type { ActionCtx, Actions } from "../types.js";

export function workbenchActions(
  ctx: ActionCtx,
): Pick<
  Actions,
  | "saveChannelPin"
  | "removeChannelPin"
  | "savePersonalApp"
  | "importDshPlugin"
  | "removePersonalApp"
  | "setPersonalAppChannels"
  | "pluginApiCatalog"
  | "personalAppRequest"
  | "saveGlobalMemory"
  | "removeGlobalMemory"
  | "seedStarterMemory"
  | "postBoardEntry"
  | "claimBoardPaths"
  | "releaseBoardClaim"
> {
  return {
    saveChannelPin: async (input: ChannelPinInput): Promise<ChannelPin | null> => {
      if (!ctx.host.saveChannelPin) return null;
      let saved: ChannelPin | null = null;
      await ctx.run(async () => {
        saved = await ctx.host.saveChannelPin!(input, ctx.data.project?.repoRoot);
        await ctx.client.invalidateQueries({ queryKey: queryKey("channelPins") });
      });
      return saved;
    },

    removeChannelPin: async (pinId: string): Promise<void> => {
      if (!ctx.host.removeChannelPin) return;
      await ctx.run(async () => {
        await ctx.host.removeChannelPin!(pinId, ctx.data.project?.repoRoot);
        await ctx.client.invalidateQueries({ queryKey: queryKey("channelPins") });
      });
    },

    savePersonalApp: async (input: SavePersonalAppInput): Promise<PersonalAppView | null> => {
      if (!ctx.host.savePersonalApp) return null;
      let saved: PersonalAppView | null = null;
      await ctx.run(async () => {
        saved = await ctx.host.savePersonalApp!(input);
        await ctx.client.invalidateQueries({ queryKey: queryKey("personalApps") });
      });
      return saved;
    },

    importDshPlugin: async (sourceDir: string): Promise<ImportDshPluginResult | null> => {
      if (!ctx.host.importDshPlugin) return null;
      let imported: ImportDshPluginResult | null = null;
      await ctx.run(async () => {
        imported = await ctx.host.importDshPlugin!(sourceDir);
        await ctx.client.invalidateQueries({ queryKey: queryKey("personalApps") });
      });
      return imported;
    },

    removePersonalApp: async (appId: string): Promise<boolean> => {
      if (!ctx.host.removePersonalApp) return false;
      let removed = false;
      await ctx.run(async () => {
        await ctx.host.removePersonalApp!(appId);
        removed = true;
        await ctx.client.invalidateQueries({ queryKey: queryKey("personalApps") });
      });
      return removed;
    },

    setPersonalAppChannels: (async (
      appId: string,
      projectOrChannels: string | readonly string[],
      maybeChannels?: readonly string[],
    ): Promise<AppChannelBinding | null> => {
      if (!ctx.host.setPersonalAppChannels) return null;
      const projectId =
        typeof projectOrChannels === "string"
          ? projectOrChannels
          : (ctx.data.project?.id ?? "align");
      const channelIds =
        typeof projectOrChannels === "string" ? (maybeChannels ?? []) : projectOrChannels;
      let binding: AppChannelBinding | null = null;
      await ctx.run(async () => {
        binding = await ctx.host.setPersonalAppChannels!(appId, projectId, channelIds);
        await ctx.client.invalidateQueries({ queryKey: queryKey("personalApps") });
      });
      return binding;
    }) as Actions["setPersonalAppChannels"],

    pluginApiCatalog: async (): Promise<PluginRuntimeApiCatalog | null> => {
      if (!ctx.host.pluginApiCatalog) return null;
      return ctx.host.pluginApiCatalog();
    },

    personalAppRequest: async (
      appId: string,
      request: PersonalAppBridgeRequest,
      context?: PersonalAppBridgeContext,
    ): Promise<PersonalAppBridgeResponse> => {
      if (!ctx.host.personalAppRequest)
        return {
          type: "align-app:response",
          requestId: request.requestId ?? "req-0",
          appId,
          ok: false,
          error: { code: "HANDLER_ERROR", message: "This Host does not serve personal apps" },
        };
      return ctx.host.personalAppRequest(appId, request, context);
    },

    saveGlobalMemory: async (input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem | null> => {
      if (!ctx.host.saveGlobalMemory) return null;
      let saved: GlobalMemoryItem | null = null;
      await ctx.run(async () => {
        saved = await ctx.host.saveGlobalMemory!(input);
        await ctx.client.invalidateQueries({ queryKey: queryKey("memories") });
      });
      return saved;
    },

    seedStarterMemory: async (card): Promise<void> => {
      if (!ctx.host.seedStarterMemory) return;
      // A quiet, once-only write: a failure leaves memories as they were, so it is not surfaced.
      const seeded = await ctx.host.seedStarterMemory(card).catch(() => null);
      if (seeded) await ctx.client.invalidateQueries({ queryKey: queryKey("memories") });
    },

    removeGlobalMemory: async (memoryId: string): Promise<void> => {
      if (!ctx.host.removeGlobalMemory) return;
      await ctx.run(async () => {
        await ctx.host.removeGlobalMemory!(memoryId);
        await ctx.client.invalidateQueries({ queryKey: queryKey("memories") });
      });
    },

    postBoardEntry: async (input: BoardPostInput): Promise<BoardEntry | null> => {
      if (!ctx.host.postBoardEntry) {
        ctx.toast(msg("当前 Host 暂不支持黑板报写入"));
        return null;
      }
      let posted: BoardEntry | null = null;
      await ctx.run(async () => {
        posted = await ctx.host.postBoardEntry!(input);
        await ctx.client.invalidateQueries({ queryKey: queryKey("board") });
      });
      return posted;
    },

    claimBoardPaths: async (input: BoardClaimInput): Promise<BoardClaim | null> => {
      if (!ctx.host.claimBoardPaths) return null;
      let claim: BoardClaim | null = null;
      await ctx.run(async () => {
        claim = await ctx.host.claimBoardPaths!(input);
        await ctx.client.invalidateQueries({ queryKey: queryKey("board") });
      });
      return claim;
    },

    releaseBoardClaim: async (runId: string): Promise<void> => {
      if (!ctx.host.releaseBoardClaim) return;
      await ctx.run(async () => {
        await ctx.host.releaseBoardClaim!(runId);
        await ctx.client.invalidateQueries({ queryKey: queryKey("board") });
      });
    },
  };
}
