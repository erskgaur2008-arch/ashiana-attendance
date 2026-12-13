export function hasRecoveryAmr(amr: unknown): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry) => {
    if (entry === "recovery") return true;
    return typeof entry === "object" && entry !== null &&
      (entry as Record<string, unknown>).method === "recovery";
  });
}
