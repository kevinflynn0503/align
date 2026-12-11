import type { RuntimeModelOption, RuntimeModelServiceTier } from "@align/contracts";

import type { Runtime } from "../../data/model.js";

/** Full per-model catalog for a runtime, falling back to plain model IDs. */
export function modelCatalogForRuntime(
  runtime: Runtime | undefined,
): readonly RuntimeModelOption[] {
  if (!runtime) return [];
  if (runtime.modelCatalog?.length) return runtime.modelCatalog;
  return runtime.models.map((id) => ({ id }));
}

/** Unique model IDs offered by a runtime for autocomplete/selection. */
export function modelIdsForRuntime(runtime: Runtime | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of modelCatalogForRuntime(runtime)) {
    const id = item.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Per-model reasoning/effort tokens following Multica's `agent.Model.Thinking` contract:
 * when a runtime supplies `modelCatalog`, a known model exposes ONLY its own `efforts`
 * (an empty list hides the effort picker); empty model uses the default model's catalog;
 * an unknown manually typed model falls back to runtime-level `efforts`.
 */
export function effortsForModel(
  runtime: Runtime | undefined,
  selectedModel: string,
): readonly string[] {
  if (!runtime) return [];
  const catalog = runtime.modelCatalog;
  if (catalog?.length) {
    const trimmed = selectedModel.trim();
    if (trimmed) {
      const exact = catalog.find((item) => item.id === trimmed);
      if (exact) return exact.efforts ?? [];
      return runtime.efforts;
    }
    const defaultEntry = catalog.find((item) => item.default);
    if (defaultEntry) return defaultEntry.efforts ?? [];
    return runtime.efforts;
  }
  return runtime.efforts;
}

/**
 * Per-model runtime-native execution tiers (e.g. Codex Speed `fast` / `standard`),
 * strictly matching Multica's `Model.ServiceTiers`. Empty array hides the tier picker.
 */
export function serviceTiersForModel(
  runtime: Runtime | undefined,
  selectedModel: string,
): readonly RuntimeModelServiceTier[] {
  const catalog = runtime?.modelCatalog;
  if (!catalog?.length) return [];
  const trimmed = selectedModel.trim();
  if (trimmed) {
    const exact = catalog.find((item) => item.id === trimmed);
    return exact?.serviceTiers ?? [];
  }
  const defaultEntry = catalog.find((item) => item.default);
  return defaultEntry?.serviceTiers ?? [];
}
