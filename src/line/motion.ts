/** Combine a user's motion preference with the operating-system preference. */
export function resolveReducedMotion(mode: "auto" | "full" | "gentle", systemPrefersReduced: boolean): boolean {
  if (mode === "gentle") return true;
  if (mode === "full") return false;
  return systemPrefersReduced;
}
