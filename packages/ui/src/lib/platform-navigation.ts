/** Application capabilities outside project content navigation. */
export function isPlatformNav(nav: string): boolean {
  return (
    ["agents", "skills", "mcp", "settings"].includes(nav) ||
    ["agent:", "skill:", "conversation:"].some((prefix) => nav.startsWith(prefix))
  );
}
