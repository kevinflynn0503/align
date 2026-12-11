import { IconSparkles, IconTerminal2 } from "@tabler/icons-react";

import type { Provider } from "../data/model.js";
import { type CliFamily, cliIdentity, type KnownCliKey } from "../lib/cli-identity.js";
import { cn } from "../lib/cn.js";

import { CLI_MARK_PATHS } from "./cli-mark-paths.js";

type MarkProps = {
  size?: number | undefined;
  className?: string | undefined;
};

function hasMarkPath(family: KnownCliKey | null): family is CliFamily {
  return family !== null && Object.hasOwn(CLI_MARK_PATHS, family);
}

/** Licensed monochrome product marks; provenance is retained with cli-mark-paths.ts. */
export function CliMark({ runtime, size = 16, className }: MarkProps & { runtime: string }) {
  const identity = cliIdentity(runtime);
  if (!hasMarkPath(identity.family)) {
    const FallbackIcon = identity.family === "antigravity" ? IconSparkles : IconTerminal2;
    return (
      <FallbackIcon
        size={size}
        className={cn("shrink-0", className)}
        role="img"
        aria-label={identity.name}
      />
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      fillRule="evenodd"
      className={cn("shrink-0", className)}
      role="img"
      aria-label={identity.name}
      focusable="false"
    >
      {CLI_MARK_PATHS[identity.family].map((path, index) => (
        <path key={index} {...path} />
      ))}
    </svg>
  );
}

/** Compatibility for provider-only settings. Agent surfaces must pass their actual runtime. */
export function ProviderMark({
  provider,
  runtime,
  ...props
}: MarkProps & { provider: Provider; runtime?: string | undefined }) {
  return <CliMark runtime={runtime?.trim() || provider} {...props} />;
}

/** User-selected Align mark. Generated image source is recorded under resources/brand. */
export function Logo({
  className,
  size = 20,
  decorative = false,
}: MarkProps & { decorative?: boolean }) {
  return (
    <img
      src={new URL("./align-mark.png", import.meta.url).href}
      width={size}
      height={size}
      className={cn("align-product-mark shrink-0 object-contain", className)}
      alt={decorative ? "" : "Align"}
      draggable={false}
    />
  );
}
