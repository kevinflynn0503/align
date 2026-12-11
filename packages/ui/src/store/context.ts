import { createContext, useContext } from "react";

import type { Store } from "./types.js";

/** Kept apart from `index.tsx` so the domain hooks can read the store without importing it back. */
export const StoreCtx = createContext<Store | null>(null);

export function useStore(): Store {
  const v = useContext(StoreCtx);
  if (!v) throw new Error("StoreProvider missing");
  return v;
}
