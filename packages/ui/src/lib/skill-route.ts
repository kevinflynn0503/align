/** A restored tab may contain malformed encoding; never let it crash the shell. */
export function skillNameFromNav(nav: string): string | null {
  if (!nav.startsWith("skill:")) return null;
  try {
    return decodeURIComponent(nav.slice(6)) || null;
  } catch {
    return null;
  }
}
