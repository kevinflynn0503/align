import { Component, type ErrorInfo, type ReactNode } from "react";

import { msg } from "../lib/i18n.js";
import { Button } from "./primitives.js";
import { ErrorCard } from "./error-card.js";

/**
 * Keeps one region's failure inside that region: the rest of the window stays
 * usable, the region shows what broke and can try again. `resetKey` clears
 * the failure when the region shows something else (another screen).
 */
export class ErrorBoundary extends Component<
  { children: ReactNode; resetKey?: unknown; className?: string },
  { error: Error | null; key: unknown }
> {
  override state: { error: Error | null; key: unknown } = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(
    props: { resetKey?: unknown },
    state: { error: Error | null; key: unknown },
  ) {
    return props.resetKey === state.key ? null : { error: null, key: props.resetKey };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Align: a view failed", error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className={this.props.className ?? "flex flex-col gap-3 p-6"}>
        <ErrorCard text={msg("这部分界面出错了。")} error={error.stack ?? error.message} />
        <div>
          <Button variant="secondary" size="sm" onClick={() => this.setState({ error: null })}>
            {msg("重试")}
          </Button>
        </div>
      </div>
    );
  }
}
