/**
 * Tag convention (TAG-01): tags are stored and filtered WITHOUT '#';
 * the '#' prefix is only added when displaying.
 */

/** "#Toán!" → "Toán". Returns null when nothing usable is left. */
export const normalizeTag = (tag: string): string | null => {
  // Keep letters (including Vietnamese), digits, underscore, hyphen, inner spaces
  const cleaned = String(tag ?? '')
    .replace(/[#.,\/?<>!@$%^&*()=+\[\]{}|\;:'"~`]/g, '')
    .trim();
  return cleaned || null;
};

/** Normalizes a list, dropping empty values and duplicates. */
export const normalizeTags = (tags: string[]): string[] =>
  [...new Set(tags.map(normalizeTag).filter((t): t is string => t !== null))];

/** "Toán" → "#Toán" (also tolerates legacy values that already have '#'). */
export const displayTag = (tag: string): string => `#${String(tag ?? '').replace(/^#+/, '')}`;
