/**
 * The identity of a search (FR-002): trimmed, inner whitespace collapsed,
 * lower-cased, cut at `maxLength` (FR-004). Two inputs that normalise to the
 * same string are one search — for the request, the cache and the history.
 */
export function normalisePhrase(raw: string, maxLength = 100): string {
    return raw.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, maxLength);
}
