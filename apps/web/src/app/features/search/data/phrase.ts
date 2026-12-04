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

/**
 * FR-004 (changed 2026-12-03): only letters and digits count toward the
 * minimum — "a!" and "?x" are too short, "mo" and "3d" are not. The phrase
 * itself keeps its punctuation; it is still the identity of the search.
 */
export function isTooShort(phrase: string, minLength: number): boolean {
    return (phrase.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < minLength;
}
