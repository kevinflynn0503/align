import { commandUsage, hostText, type ChannelPinKind } from "@align/contracts";

import { CommandError, defineCommand, optionalStr, required, type Command } from "../registry.js";

const PIN_KINDS = new Set<string>(["doc", "web", "app"]);

const channelPin = defineCommand({
  name: "channel.pin",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const channelId = required(text, channelPin.descriptor, args, "channelId");
    const rawKind = required(text, channelPin.descriptor, args, "kind");
    if (!PIN_KINDS.has(rawKind)) {
      throw new CommandError(
        "bad_args",
        `Invalid channel pin kind: ${rawKind}`,
        commandUsage(channelPin.descriptor),
      );
    }
    const title = required(text, channelPin.descriptor, args, "title");
    const target = required(text, channelPin.descriptor, args, "target");
    const subtitle = optionalStr(args.subtitle);
    const pin = await ctx.deps.host.saveChannelPin({
      channelId,
      kind: rawKind as ChannelPinKind,
      title,
      target,
      ...(subtitle ? { subtitle } : {}),
    });
    return { pin };
  },
});

const channelUnpin = defineCommand({
  name: "channel.unpin",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const pinId = required(text, channelUnpin.descriptor, args, "pinId");
    await ctx.deps.host.removeChannelPin(pinId);
    return { ok: true, pinId };
  },
});

const appInspect = defineCommand({
  name: "app.inspect",
  async handler(ctx) {
    return ctx.deps.host.pluginApiCatalog();
  },
});

export const channelCommands: readonly Command[] = [channelPin, channelUnpin, appInspect];
