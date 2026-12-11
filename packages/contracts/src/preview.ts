/** A registered project page the Host has made available to an isolated renderer. */
export interface PreviewSource {
  readonly resourceId: string;
  readonly title: string;
  readonly path: string;
  readonly kind: string;
  readonly binding: PreviewSourceBinding;
}

export type PreviewSourceVersion =
  | {
      readonly kind: "working-tree";
      readonly branch: string | null;
      readonly head: string;
      readonly tree: string;
      readonly state: string;
      readonly dirtyPaths: readonly string[];
    }
  | {
      readonly kind: "review";
      readonly candidateCommit: string;
      readonly candidateTree: string;
      readonly candidateState: string;
      readonly targetBranch: string;
      readonly targetCommit: string;
      readonly checkedAt: string;
      readonly dirtyPaths: readonly string[];
    };

export interface PreviewSourceBinding {
  readonly mode: "example" | "project" | "review";
  readonly service: "loopback";
  readonly repoRoot: string;
  readonly workspaceId: string | null;
  readonly runId: string | null;
  readonly workId: string | null;
  readonly openedAt: string;
  readonly workspace?: {
    readonly branch: string | null;
    readonly dirty: boolean;
    readonly setupPhase?: string;
    readonly origin?: {
      readonly ref: string;
      readonly uncommittedPaths: readonly string[];
      readonly included: boolean;
    };
  };
  readonly version: PreviewSourceVersion;
}

export interface PreviewOpenInput {
  readonly resourceId: string;
  readonly source:
    | { readonly kind: "project"; readonly workId?: string }
    | { readonly kind: "review"; readonly runId: string; readonly workId: string };
}

export interface PreviewPermissions {
  readonly scripts: true;
  readonly projectFiles: "entry-directory" | "bundled-output" | "dev-server-output";
  readonly network: "external-subresources-blocked";
  readonly navigation: "local-or-exit";
  readonly managementBridge: "blocked";
}

export type PreviewRuntime =
  | { readonly kind: "static-html" }
  | { readonly kind: "component-bundle"; readonly compiler: "esbuild"; readonly builtAt: string }
  | {
      readonly kind: "dev-server";
      readonly runner: "pnpm" | "npm";
      readonly script: string;
      readonly readyAt: string;
      readonly logs: readonly string[];
    };

export interface PreviewSession {
  readonly id: string;
  readonly url: string;
  readonly source: PreviewSource;
  readonly permissions: PreviewPermissions;
  readonly status: "ready";
  /** Optional for older Hosts; component builds never expose their source tree. */
  readonly runtime?: PreviewRuntime;
  /** Public correlation value for the deliberately tiny postMessage protocol. */
  readonly channel: string;
}

export type PreviewRuntimeStatus = "ready" | "stale" | "invalid" | "failed" | "exited" | "unknown";

export interface PreviewStatus {
  readonly id: string;
  readonly status: PreviewRuntimeStatus;
  readonly checkedAt: string;
  readonly reason?: string;
  readonly source?: PreviewSource;
  /** A bounded tail owned by a registered dev-server process. */
  readonly logs?: readonly string[];
}

export interface PreviewCloseReceipt {
  readonly id: string;
  readonly status: "closed" | "already_closed";
}

export type PreviewMessage =
  | { readonly scope: "align-preview"; readonly channel: string; readonly type: "ready" }
  | {
      readonly scope: "align-preview";
      readonly channel: string;
      readonly type: "navigate";
      readonly path: string;
    }
  | {
      readonly scope: "align-preview";
      readonly channel: string;
      readonly type: "external";
      readonly url: string;
    }
  | {
      readonly scope: "align-preview";
      readonly channel: string;
      readonly type: "error" | "resource_error";
      readonly message: string;
    };

export function isPreviewMessage(value: unknown, channel: string): value is PreviewMessage {
  try {
    if (!value || typeof value !== "object") return false;
    const message = value as Record<string, unknown>;
    if (message.scope !== "align-preview" || message.channel !== channel) return false;
    const exact = (...keys: string[]) => {
      const actual = Object.keys(message).sort();
      return (
        actual.length === keys.length && actual.every((key, index) => key === keys.sort()[index])
      );
    };
    if (message.type === "ready") return exact("scope", "channel", "type");
    if (message.type === "navigate")
      return (
        exact("scope", "channel", "type", "path") &&
        typeof message.path === "string" &&
        message.path.length <= 4096
      );
    if (message.type === "external")
      return (
        exact("scope", "channel", "type", "url") &&
        typeof message.url === "string" &&
        message.url.length <= 4096
      );
    if (message.type === "error" || message.type === "resource_error")
      return (
        exact("scope", "channel", "type", "message") &&
        typeof message.message === "string" &&
        message.message.length <= 4096
      );
    return false;
  } catch {
    return false;
  }
}
