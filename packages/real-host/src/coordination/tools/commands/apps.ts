import {
  commandUsage,
  hostText,
  type CommandDescriptor,
  type PersonalAppPermission,
  type PersonalAppSlot,
  type PersonalAppView,
  type PluginToolDescriptor,
} from "@align/contracts";
import { PERSONAL_APP_PERMISSIONS, PERSONAL_APP_SLOTS } from "@align/plugin-kernel";

import {
  CommandError,
  defineCommand,
  list,
  optionalStr,
  required,
  type Command,
  type CommandArgs,
  type CommandContext,
  type HostCallbacks,
} from "../registry.js";

/*
 * The personal-app commands: how an Agent in a conversation registers, pins
 * and maintains an app the person asked for. Every write goes through the
 * Host's own personal-app store, which writes `~/.align/apps/<id>/` and
 * hot-reloads it — the Agent's sandbox could not reach that directory, and
 * must not try.
 */

const MAX_SOURCE_BYTES = 512 * 1024;
const MAX_TITLE = 80;
const MAX_SUBTITLE = 200;
const MAX_TOOLS = 16;
const APP_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;

type AppHost = Required<
  Pick<
    HostCallbacks,
    "personalApps" | "savePersonalApp" | "removePersonalApp" | "setPersonalAppChannels"
  >
>;

const say = (ctx: CommandContext, zh: string, en: string): string =>
  ctx.language === "en" ? en : zh;

const badArgs = (ctx: CommandContext, d: CommandDescriptor, zh: string, en: string) =>
  new CommandError("bad_args", say(ctx, zh, en), commandUsage(d));

function appHost(ctx: CommandContext): AppHost {
  const host = ctx.deps.host;
  if (
    !host.personalApps ||
    !host.savePersonalApp ||
    !host.removePersonalApp ||
    !host.setPersonalAppChannels
  ) {
    const text = hostText(ctx.language);
    throw new CommandError("unsupported", text.errors.unsupportedHere, text.hints.unknownCommand);
  }
  return host as AppHost;
}

function projectId(ctx: CommandContext): string {
  const id = ctx.project?.id;
  if (!id) {
    const text = hostText(ctx.language);
    throw new CommandError("no_project", text.errors.noProject, text.hints.unknownCommand);
  }
  return id;
}

function appId(ctx: CommandContext, d: CommandDescriptor, args: CommandArgs): string {
  const id = required(hostText(ctx.language), d, args, "appId");
  if (!APP_ID.test(id))
    throw badArgs(
      ctx,
      d,
      `应用 id 只能用小写字母、数字、- 和 _：${id}`,
      `An app id may only use lowercase letters, digits, - and _: ${id}`,
    );
  return id;
}

async function findApp(ctx: CommandContext, id: string): Promise<PersonalAppView> {
  const app = (await appHost(ctx).personalApps(projectId(ctx))).find((a) => a.manifest.id === id);
  if (!app)
    throw new CommandError(
      "not_found",
      say(ctx, `找不到个人应用 ${id}`, `Unknown personal app ${id}`),
      say(ctx, "先用 app_list 看有哪些应用。", "Run app_list to see the apps there are."),
    );
  return app;
}

/** Channel ids that exist in this project, or a `bad_args` naming the first that does not. */
async function channelIds(
  ctx: CommandContext,
  d: CommandDescriptor,
  raw: readonly string[],
): Promise<string[]> {
  const ids = [...new Set(raw.map((id) => id.trim()).filter(Boolean))];
  const known = new Set((await ctx.deps.host.areas()).map((area) => area.id));
  const unknown = ids.find((id) => !known.has(id));
  if (unknown)
    throw new CommandError(
      "bad_args",
      hostText(ctx.language).errors.unknownArea(unknown),
      commandUsage(d),
    );
  return ids;
}

function oneOf<T extends string>(
  ctx: CommandContext,
  d: CommandDescriptor,
  values: readonly string[],
  allowed: readonly T[],
  name: string,
): T[] | undefined {
  if (values.length === 0) return undefined;
  const wrong = values.find((value) => !(allowed as readonly string[]).includes(value));
  if (wrong)
    throw badArgs(
      ctx,
      d,
      `${name} 不支持 ${wrong}，可选：${allowed.join(" | ")}`,
      `${name} does not accept ${wrong}; allowed: ${allowed.join(" | ")}`,
    );
  return [...new Set(values)] as T[];
}

function tools(
  ctx: CommandContext,
  d: CommandDescriptor,
  raw: string | undefined,
): PluginToolDescriptor[] | undefined {
  if (raw === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const valid =
    Array.isArray(parsed) &&
    parsed.length <= MAX_TOOLS &&
    parsed.every(
      (t) =>
        typeof t === "object" &&
        t !== null &&
        typeof (t as { name?: unknown }).name === "string" &&
        (t as { name: string }).name.trim() !== "" &&
        typeof (t as { description?: unknown }).description === "string",
    );
  if (!valid)
    throw badArgs(
      ctx,
      d,
      `tools 必须是最多 ${MAX_TOOLS} 项的 JSON 数组 [{"name","description"}]`,
      `tools must be a JSON array of at most ${MAX_TOOLS} items [{"name","description"}]`,
    );
  return (parsed as { name: string; description: string }[]).map((t) => ({
    name: t.name.trim(),
    description: t.description,
  }));
}

/** What an Agent needs to know about an app, without its source. */
const summary = (app: PersonalAppView) => ({
  id: app.manifest.id,
  title: app.manifest.title,
  ...(app.manifest.subtitle ? { subtitle: app.manifest.subtitle } : {}),
  version: app.manifest.version,
  slots: app.manifest.slots,
  permissions: app.manifest.permissions,
  ...(app.manifest.tools ? { declaredTools: app.manifest.tools.map((t) => t.name) } : {}),
  enabled: app.enabled,
  pinnedChannelIds: app.pinnedChannelIds,
  updatedAt: app.updatedAt,
});

const appList = defineCommand({
  name: "app.list",
  async handler(ctx) {
    const apps = await appHost(ctx).personalApps(projectId(ctx));
    return { apps: apps.map(summary) };
  },
});

const appGet = defineCommand({
  name: "app.get",
  async handler(ctx, args) {
    const app = await findApp(ctx, appId(ctx, appGet.descriptor, args));
    return {
      app: { ...summary(app), entry: app.manifest.entry, sourceCode: app.sourceCode ?? "" },
    };
  },
});

const appSave = defineCommand({
  name: "app.save",
  async handler(ctx, args) {
    const d = appSave.descriptor;
    const host = appHost(ctx);
    const pid = projectId(ctx);
    const rawId = optionalStr(args.id);
    if (rawId !== undefined && !APP_ID.test(rawId))
      throw badArgs(
        ctx,
        d,
        `应用 id 只能用小写字母、数字、- 和 _：${rawId}`,
        `An app id may only use lowercase letters, digits, - and _: ${rawId}`,
      );
    const title = required(hostText(ctx.language), d, args, "title");
    const subtitle = optionalStr(args.subtitle);
    if (title.length > MAX_TITLE || (subtitle?.length ?? 0) > MAX_SUBTITLE)
      throw badArgs(
        ctx,
        d,
        `标题最多 ${MAX_TITLE} 字，说明最多 ${MAX_SUBTITLE} 字`,
        `The title may be at most ${MAX_TITLE} characters and the subtitle ${MAX_SUBTITLE}`,
      );
    const sourceCode = typeof args.sourceCode === "string" ? args.sourceCode : undefined;
    if (sourceCode !== undefined && Buffer.byteLength(sourceCode, "utf8") > MAX_SOURCE_BYTES)
      throw badArgs(ctx, d, "sourceCode 超过 512KB", "sourceCode exceeds 512KB");
    const existing = rawId
      ? (await host.personalApps(pid)).find((a) => a.manifest.id === rawId)
      : undefined;
    if (!existing && !sourceCode?.trim())
      throw badArgs(
        ctx,
        d,
        "新建应用必须给出 sourceCode（完整 HTML）",
        "A new app needs sourceCode (the complete HTML)",
      );
    const slots = oneOf<PersonalAppSlot>(ctx, d, list(args.slots), PERSONAL_APP_SLOTS, "slots");
    const permissions = oneOf<PersonalAppPermission>(
      ctx,
      d,
      list(args.permissions),
      PERSONAL_APP_PERMISSIONS,
      "permissions",
    );
    const declared = tools(ctx, d, optionalStr(args.tools));
    const saved = await host.savePersonalApp({
      ...(rawId ? { id: rawId } : {}),
      title,
      ...(subtitle !== undefined ? { subtitle } : {}),
      ...(sourceCode?.trim() ? { sourceCode } : {}),
      ...(slots ? { slots } : {}),
      ...(permissions ? { permissions } : {}),
      ...(declared ? { tools: declared } : {}),
    });
    const view = (await host.personalApps(pid)).find((a) => a.manifest.id === saved.manifest.id);
    return { created: !existing, app: summary(view ?? saved) };
  },
});

const appPin = defineCommand({
  name: "app.pin",
  async handler(ctx, args) {
    const d = appPin.descriptor;
    const app = await findApp(ctx, appId(ctx, d, args));
    const channels = await channelIds(ctx, d, list(args.channels));
    if (channels.length === 0) required(hostText(ctx.language), d, args, "channels");
    const next = [...new Set([...app.pinnedChannelIds, ...channels])];
    const binding = await appHost(ctx).setPersonalAppChannels(
      app.manifest.id,
      projectId(ctx),
      next,
    );
    return { appId: app.manifest.id, pinnedChannelIds: binding.channelIds };
  },
});

const appUnpin = defineCommand({
  name: "app.unpin",
  async handler(ctx, args) {
    const d = appUnpin.descriptor;
    const app = await findApp(ctx, appId(ctx, d, args));
    const drop = new Set(
      list(args.channels)
        .map((id) => id.trim())
        .filter(Boolean),
    );
    const next = drop.size ? app.pinnedChannelIds.filter((id) => !drop.has(id)) : [];
    const binding = await appHost(ctx).setPersonalAppChannels(
      app.manifest.id,
      projectId(ctx),
      next,
    );
    return { appId: app.manifest.id, pinnedChannelIds: binding.channelIds };
  },
});

const appRemove = defineCommand({
  name: "app.remove",
  async handler(ctx, args) {
    const app = await findApp(ctx, appId(ctx, appRemove.descriptor, args));
    await appHost(ctx).removePersonalApp(app.manifest.id);
    return { ok: true, appId: app.manifest.id };
  },
});

export const appCommands: readonly Command[] = [
  appList,
  appGet,
  appSave,
  appPin,
  appUnpin,
  appRemove,
];
