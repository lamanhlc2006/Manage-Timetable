/**
 * Helper to escape special regular expression characters in user input strings
 * to prevent Regex Injection and ReDoS attacks.
 */
export const escapeRegex = (text: string): string => {
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
};

/**
 * Canonical form of a tag (TAG-01): stored without the leading '#', which is only
 * added for display. "#Toán " → "Toán".
 */
export const normalizeTag = (tag: unknown): string =>
  String(tag ?? '').trim().replace(/^#+/, '').trim();

/** Normalizes, drops empty values and removes duplicates while keeping order. */
export const normalizeTags = (tags: unknown): string[] => {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.map(normalizeTag).filter(Boolean))];
};

/** Escapes text for safe insertion into HTML (NOT-05). */
export const escapeHtml = (text: unknown): string =>
  String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
