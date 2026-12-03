/**
 * The identity of a search (FR-002): trimmed, inner whitespace collapsed,
 * lower-cased, cut at `maxLength` (FR-004). Two inputs that normalise to the
 * same string are one search — for the request, the cache and the history.
 */
export function normalisePhrase(raw: string, maxLength = 100): string {
    const phrase = raw.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, maxLength);
    // Only punctuation is no phrase at all (spec Edge Cases; QA bug, 2026-12-03).
    return /[\p{L}\p{N}]/u.test(phrase) ? phrase : '';
}
