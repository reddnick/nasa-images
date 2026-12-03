import { HistoryConfig } from '../../../core/config/history-config.token';

import { IndexEntry } from './history.models';
import { matchWords, rankSuggestions, segments, suggest } from './suggest';

const CONFIG: HistoryConfig = {
    maxEntries: 100,
    maxSuggestions: 8,
    prefixWindowMs: 10_000,
    persistDebounceMs: 250,
    storageKey: 'k',
};

const entry = (phrase: string, weight = 1, lastUsedAt = 1_000): IndexEntry => ({
    phrase,
    words: phrase.split(' '),
    weight,
    lastUsedAt,
});

describe('matchWords', () => {
    it('FR-008: every typed word must start some word of the phrase, in any order', () => {
        expect(matchWords(['land'], ['moon', 'landing'])).toEqual([{ wordIndex: 1, prefixLength: 4 }]);
        expect(matchWords(['ro', 'ma'], ['mars', 'rover'])).toEqual([
            { wordIndex: 1, prefixLength: 2 },
            { wordIndex: 0, prefixLength: 2 },
        ]);
    });

    it('FR-009: a typed word that starts no phrase word is no match', () => {
        expect(matchWords(['land', 'x'], ['moon', 'landing'])).toBeNull();
    });

    it('FR-008: typed words must match distinct phrase words ("mo mo" does not match "moon")', () => {
        expect(matchWords(['mo', 'mo'], ['moon'])).toBeNull();
        expect(matchWords(['mo', 'mo'], ['moon', 'mode'])).not.toBeNull();
    });

    it('FR-008: matching is a prefix match, not a substring one', () => {
        expect(matchWords(['oon'], ['moon'])).toBeNull();
    });

    it('FR-009, FR-023 (review): more typed words than phrase words is no match, decided without searching', () => {
        const words = ['a', 'a', 'a', 'a', 'a', 'a', 'a', 'a', 'a', 'a'];
        const typed = [...words, 'a'];
        const started = performance.now();
        for (let i = 0; i < 1_000; i++) expect(matchWords(typed, words)).toBeNull();
        expect(performance.now() - started).toBeLessThan(50);
    });
});

describe('suggest', () => {
    const index = [
        entry('moon', 3, 3_000),
        entry('moon landing', 5, 2_000),
        entry('moon phases', 1, 4_000),
        entry('mars rover', 2, 1_000),
    ];

    it('FR-007, FR-010: suggestions are ordered by weight, then by recency', () => {
        expect(suggest(index, 'mo', CONFIG).map(s => s.phrase)).toEqual(['moon landing', 'moon', 'moon phases']);
    });

    it('FR-012: the phrase equal to the typed text is excluded even when nothing else matches', () => {
        expect(suggest(index, 'moon phases', CONFIG)).toEqual([]);
    });

    it('FR-008: words match in any order ("land moo" → "moon landing")', () => {
        expect(suggest(index, 'land moo', CONFIG).map(s => s.phrase)).toEqual(['moon landing']);
    });

    it('FR-009: phrases that match only some typed words are not suggested', () => {
        expect(suggest(index, 'moon rover', CONFIG)).toEqual([]);
    });

    it('FR-011: with nothing typed, the most recently used phrases are suggested', () => {
        expect(suggest(index, '', CONFIG).map(s => s.phrase)).toEqual([
            'moon phases',
            'moon',
            'moon landing',
            'mars rover',
        ]);
        expect(suggest(index, '   ', CONFIG).map(s => s.phrase)[0]).toBe('moon phases');
    });

    it('FR-012: a phrase equal to the typed text is not suggested again', () => {
        expect(suggest(index, ' Moon ', CONFIG).map(s => s.phrase)).toEqual(['moon landing', 'moon phases']);
    });

    it('FR-007: at most the configured number of suggestions', () => {
        const many = Array.from({ length: 20 }, (_, i) => entry(`moon ${i}`, i));
        expect(suggest(many, 'moon', CONFIG)).toHaveLength(8);
        expect(suggest(many, '', { ...CONFIG, maxSuggestions: 3 })).toHaveLength(3);
    });

    it('FR-013: each suggestion carries the matched ranges as segments', () => {
        const [first] = suggest([entry('moon landing')], 'land mo', CONFIG);
        expect(first?.segments).toEqual([
            { text: 'mo', matched: true },
            { text: 'on ', matched: false },
            { text: 'land', matched: true },
            { text: 'ing', matched: false },
        ]);
    });

    it('FR-023: a hundred phrases and twenty keystrokes stay well under 50 ms per call', () => {
        const big = Array.from({ length: 100 }, (_, i) =>
            entry(`phrase number ${i} about the moon and mars ${i % 7}`, i % 5, i),
        );
        const typed = 'moon and ma';
        let slowest = 0;
        for (let i = 1; i <= Math.min(20, typed.length); i++) {
            const started = performance.now();
            suggest(big, typed.slice(0, i), CONFIG);
            slowest = Math.max(slowest, performance.now() - started);
        }
        expect(slowest).toBeLessThan(50);
    });
});

describe('rankSuggestions and segments', () => {
    it('FR-010 (changed 2026-12-03): weight first, then recency — no "exact first", a phrase gets no bonus for its text', () => {
        const ordered = [entry('b', 1, 1), entry('a', 9, 1), entry('c', 9, 5), entry('x', 1, 9)].sort(rankSuggestions);
        expect(ordered.map(e => e.phrase)).toEqual(['c', 'a', 'x', 'b']);
        expect(rankSuggestions.length).toBe(2);
    });

    it('FR-013: segments cover the whole phrase in order', () => {
        const parts = segments('mars rover', [{ wordIndex: 1, prefixLength: 3 }]);
        expect(parts.map(p => p.text).join('')).toBe('mars rover');
        expect(parts).toEqual([
            { text: 'mars ', matched: false },
            { text: 'rov', matched: true },
            { text: 'er', matched: false },
        ]);
    });
});
