/** A phrase that produced results (query-history spec, Key Entities). Identity is the normalised phrase. */
export interface RememberedQuery {
    readonly phrase: string;
    /** `splitWords(phrase)`, derived — never trusted from storage. */
    readonly words: readonly string[];
    readonly firstUsedAt: number;
    readonly lastUsedAt: number;
    /** ≥ 1: searches that completed with matches (FR-002). */
    readonly useCount: number;
    /** ≥ 0: images opened from this phrase (FR-006). */
    readonly openCount: number;
    readonly lastMatchCount: number;
}

/** What the suggestion engine needs per phrase, memoised in a selector (FR-024). */
export interface IndexEntry {
    readonly phrase: string;
    readonly words: readonly string[];
    /** `useCount + openCount` (FR-010). */
    readonly weight: number;
    readonly lastUsedAt: number;
}

/** A typed word matched as the prefix of one phrase word. */
export interface MatchedWord {
    readonly wordIndex: number;
    readonly prefixLength: number;
}

/** A slice of a suggestion's phrase, matched or not — rendered as `<mark>` or text (FR-013). */
export interface Segment {
    readonly text: string;
    readonly matched: boolean;
}

export interface Suggestion {
    readonly phrase: string;
    readonly segments: readonly Segment[];
    readonly weight: number;
}
