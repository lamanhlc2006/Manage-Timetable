/**
 * Merges a partial filter update into the current filters (FLT-01).
 * Keys set to undefined / '' / [] are removed. Returns `prev` itself when nothing
 * changed, so React skips the re-render and the refetch.
 */
export const mergeFilters = <T extends Record<string, unknown>>(prev: T, changed: Partial<T>): T => {
  const merged: Record<string, unknown> = { ...prev, ...changed };
  Object.keys(merged).forEach((k) => {
    const v = merged[k];
    if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) delete merged[k];
  });
  return JSON.stringify(merged) === JSON.stringify(prev) ? prev : (merged as T);
};
