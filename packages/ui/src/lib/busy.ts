import { useEffect, useRef, useState } from "react";

/**
 * One press for an action whose effect arrives later. 派发, 合并 and 打回 hand
 * work to the Host and return immediately; the row they sit in only changes
 * when the Run does, so without this the button stays pressable and a second
 * click sends a second command.
 *
 * `signal` is whatever proves the command landed — a task's status, a review's
 * decision. When it changes, the button is live again.
 */
export function useBusy(signal: unknown): { busy: boolean; start: () => void; finish: () => void } {
  const [busy, setBusy] = useState(false);
  const seen = useRef(signal);
  useEffect(() => {
    if (seen.current === signal) return;
    seen.current = signal;
    setBusy(false);
  }, [signal]);
  return { busy, start: () => setBusy(true), finish: () => setBusy(false) };
}
