import { utcDateStart, validReviewWindow } from './review-window.js';

export { utcDateStart };

export function expiryTime(mission) {
  return utcDateStart(mission.expiresAt) + 86400000;
}
export function effectiveStatus(mission, now = new Date()) {
  if (mission.example) return 'example';
  if (!validReviewWindow(mission.verifiedAt, mission.expiresAt, now)) return 'expired';
  const expiry = expiryTime(mission);
  const currentTime = now.getTime();
  if (!Number.isFinite(expiry) || !Number.isFinite(currentTime) || currentTime >= expiry) return 'expired';
  return mission.status;
}
const SPANISH_ACUTE_VOWELS = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' };

/**
 * Normalize a search query for case-insensitive, accent-tolerant matching.
 *
 * Matching policy:
 * - Unicode NFC normalization is applied before and after lowercasing to handle
 *   canonically equivalent sequences (e.g., "é" U+00E9 ≡ "é" U+0065 U+0301).
 * - Case folding uses locale-independent toLowerCase() (not Turkish, Lithuanian, etc.);
 *   ASCII letters are folded uniformly; non-ASCII behavior follows the Unicode default.
 * - ONLY the five Spanish acute vowels (á, é, í, ó, ú) are folded to their
 *   base vowels (a, e, i, o, u). All other diacritical marks are preserved:
 *   - ñ (tilde) stays distinct from n
 *   - ü, ï, ä, ö, etc. (diaeresis/umlaut) stay distinct from u, i, a, o
 *   - Grave (à, è), circumflex (â, ê), cedilla (ç), ring (å), ogonek, etc. preserved
 *   - Non-Latin scripts (Cyrillic, Greek, Devanagari, Arabic, Hebrew, CJK, Hangul)
 *     are preserved; matching uses includes() for case-insensitive substring search
 *     after NFC + toLowerCase normalization.
 * - Displayed text is never modified; only the search query and haystack are normalized.
 *
 * @param {string} value - The search query string
 * @returns {string} Normalized query for matching against normalized haystack
 */
function normalizeSearch(value) {
  // Use the same casing in every browser locale and fold only these five vowels.
  return value.normalize('NFC')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[áéíóú]/g, vowel => SPANISH_ACUTE_VOWELS[vowel]);
}
export function filterMissions(missions, filters, now = new Date()) {
  const query = normalizeSearch((filters.search || '').trim());
  return missions.filter(m => {
    if (m.example) return false;
    const haystack = normalizeSearch([m.title, m.description, m.organization, m.skill, m.location].join(' '));
    return (!query || haystack.includes(query)) &&
      (!filters.skill || m.skill === filters.skill) &&
      (!filters.location || m.location === filters.location) &&
      (!filters.language || m.languages.includes(filters.language)) &&
      (!filters.mode || m.mode === filters.mode) &&
      (!filters.effort || m.effort === filters.effort) &&
      (!filters.status || effectiveStatus(m, now) === filters.status);
  });
}
export function safeUrl(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}
export function reviewedContributions(ledger) {
  return ledger.contributions.filter(c => c.status === 'reviewed' && c.reviewer && safeUrl(c.evidence));
}
