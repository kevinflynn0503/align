import type { ChannelPin, ChannelPinInput, ChannelPinKind } from "@align/contracts";
import { randomUUID } from "node:crypto";

import { records, text, type Value } from "./workflow-store.js";

export const PINS_FILE = "pins.yaml";

export const CHANNEL_PIN_KINDS: readonly ChannelPinKind[] = ["doc", "web", "app"];
const PIN_KINDS = new Set<string>(CHANNEL_PIN_KINDS);

function pinView(raw: Value): ChannelPin {
  const kind = text(raw.kind);
  const subtitle = text(raw.subtitle);
  return {
    id: text(raw.id),
    channelId: text(raw.channelId),
    kind: (PIN_KINDS.has(kind) ? kind : "doc") as ChannelPinKind,
    title: text(raw.title) || text(raw.target),
    target: text(raw.target),
    ...(subtitle ? { subtitle } : {}),
    createdAt: text(raw.createdAt),
  };
}

export function channelPinsOf(document: Value, channelId?: string): ChannelPin[] {
  const wanted = channelId?.trim();
  return records(document.pins)
    .filter((raw) => text(raw.id) && text(raw.channelId) && text(raw.target))
    .map(pinView)
    .filter((pin) => !wanted || pin.channelId === wanted);
}

export function saveChannelPinRecord(document: Value, input: ChannelPinInput): ChannelPin {
  const channelId = input.channelId.trim();
  const title = input.title.trim();
  const target = input.target.trim();
  const subtitle = input.subtitle?.trim();
  if (!channelId) throw new Error("A channel pin requires a channelId");
  if (!title) throw new Error("A channel pin requires a title");
  if (!target) throw new Error("A channel pin requires a target");
  if (!PIN_KINDS.has(input.kind))
    throw new Error(`Invalid channel pin kind: ${String(input.kind)}`);

  const list = records(document.pins);
  const existing = input.id
    ? list.find((raw) => text(raw.id) === input.id)
    : list.find(
        (raw) =>
          text(raw.channelId) === channelId &&
          text(raw.kind) === input.kind &&
          text(raw.target) === target,
      );

  const pin: ChannelPin = {
    id: text(existing?.id) || input.id?.trim() || `pin-${randomUUID().slice(0, 8)}`,
    channelId,
    kind: input.kind,
    title,
    target,
    ...(subtitle ? { subtitle } : {}),
    createdAt: text(existing?.createdAt) || new Date().toISOString(),
  };
  const record: Value = { ...pin };
  if (existing) list[list.indexOf(existing)] = record;
  else list.push(record);
  document.pins = list;
  return pinView(record);
}

export function removeChannelPinRecord(document: Value, pinId: string): void {
  document.pins = records(document.pins).filter((raw) => text(raw.id) !== pinId);
}
