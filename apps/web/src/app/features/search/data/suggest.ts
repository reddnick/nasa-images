import { HistoryConfig } from '../../../core/config/history-config.token';

import { IndexEntry, MatchedWord, Segment, Suggestion } from './history.models';
import { normalisePhrase } from './phrase';
import { splitWords } from './words';

const WORD = /[\p{L}\p{N}]+/gu;

/**
 * FR-008, FR-009: every typed word must be the prefix of a *distinct* word
 * of the phrase, in any order. Phrases have at most a handful of words, so
 * a small backtracking search is both exact and cheap ("mo mo" must not
 * match "moon", but does match "moon mode").
 */
export function matchWords(typed: readonly string[], words: readonly string[]): MatchedWord[] | null {
    // Each typed word needs a distinct phrase word: more typed than present can never match, and
    // trying would be a factorial search (review, 2026-12-03).
    if (typed.length > words.length) return null;
    const used = new Set<number>();
    const matched: MatchedWord[] = [];

    const assign = (position: number): boolean => {
        const needle = typed[position];
        if (needle === undefined) return true;
        for (let index = 0; index < words.length; index++) {
            if (used.has(index) || !words[index]?.startsWith(needle)) continue;
            used.add(index);
            matched.push({ wordIndex: index, prefixLength: needle.length });
            if (assign(position + 1)) return true;
            used.delete(index);
            matched.pop();
        }
        return false;
    };

    return assign(0) ? matched : null;
}

/** FR-010: an exact phrase first, then the heavier (more used, more opened), then the more recent. */
export function rankSuggestions(a: IndexEntry, b: IndexEntry, typedPhrase: string): number {
    const exact = Number(b.phrase === typedPhrase) - Number(a.phrase === typedPhrase);
    return exact || b.weight - a.weight || b.lastUsedAt - a.lastUsedAt;
}

/** FR-013: the phrase cut into matched and unmatched slices, in order, covering it whole. */
export function segments(phrase: string, match: readonly MatchedWord[]): Segment[] {
    const positions = [...phrase.matchAll(WORD)].map(found => found.index);
    const ranges = match
        .map(({ wordIndex, prefixLength }) => {
            const start = positions[wordIndex];
            return start === undefined ? null : { start, end: start + prefixLength };
        })
        .filter((range): range is { start: number; end: number } => range !== null)
        .sort((a, b) => a.start - b.start);

    const parts: Segment[] = [];
    let cursor = 0;
    for (const { start, end } of ranges) {
        if (start > cursor) parts.push({ text: phrase.slice(cursor, start), matched: false });
        parts.push({ text: phrase.slice(start, end), matched: true });
        cursor = end;
    }
    if (cursor < phrase.length) parts.push({ text: phrase.slice(cursor), matched: false });
    return parts;
}

/**
 * The suggestions for what is in the field (FR-007–FR-013): nothing typed
 * → the most recently used phrases (FR-011); otherwise the phrases whose
 * words are all prefixed by the typed words, ranked, without the phrase
 * equal to the typed text (FR-012), at most `maxSuggestions`.
 */
export function suggest(
    index: readonly IndexEntry[],
    typedRaw: string,
    config: Pick<HistoryConfig, 'maxSuggestions'>,
): Suggestion[] {
    const typed = normalisePhrase(typedRaw);
    const typedWords = splitWords(typed);

    if (typedWords.length === 0) {
        return [...index]
            .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
            .slice(0, config.maxSuggestions)
            .map(entry => ({ phrase: entry.phrase, segments: segments(entry.phrase, []), weight: entry.weight }));
    }

    const matched: { entry: IndexEntry; match: MatchedWord[] }[] = [];
    for (const entry of index) {
        if (entry.phrase === typed) continue;
        const match = matchWords(typedWords, entry.words);
        if (match) matched.push({ entry, match });
    }

    return matched
        .sort((a, b) => rankSuggestions(a.entry, b.entry, typed))
        .slice(0, config.maxSuggestions)
        .map(({ entry, match }) => ({
            phrase: entry.phrase,
            segments: segments(entry.phrase, match),
            weight: entry.weight,
        }));
}
