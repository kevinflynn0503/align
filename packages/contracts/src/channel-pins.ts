/**
 * Feishu-group-style `#频道` top pinned items (`.work/pins.yaml`).
 * A pin attaches a project document, an external web URL, or a personal app
 * reference onto a specific channel's top bar.
 */
export type ChannelPinKind = "doc" | "web" | "app";

export interface ChannelPin {
  readonly id: string;
  readonly channelId: string;
  readonly kind: ChannelPinKind;
  readonly title: string;
  readonly target: string;
  readonly subtitle?: string;
  readonly createdAt: string;
}

export interface ChannelPinInput {
  readonly id?: string;
  readonly channelId: string;
  readonly kind: ChannelPinKind;
  readonly title: string;
  readonly target: string;
  readonly subtitle?: string;
}
