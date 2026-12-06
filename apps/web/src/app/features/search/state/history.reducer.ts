import { createEntityAdapter, EntityState } from '@ngrx/entity';
import { Action, ActionReducer, createReducer, on } from '@ngrx/store';

import { DEFAULT_HISTORY_CONFIG, HistoryConfig } from '../../../core/config/history-config.token';
import { keepMostRecentlyUsed } from '../data/history-cap';
import { RememberedQuery } from '../data/history.models';
import { splitWords } from '../data/words';

import { historyActions, RemoteHistory } from './history.actions';

export const HISTORY_FEATURE_KEY = 'history';

/** Keyed by the normalised phrase — the identity of a search (FR-002). Order is decided by selectors. */
export const historyAdapter = createEntityAdapter<RememberedQuery>({
    selectId: (entry: RememberedQuery) => entry.phrase,
    sortComparer: false,
});

export interface HistoryState extends EntityState<RememberedQuery> {
    /** Suggestions wait for the restore from storage (FR-021). */
    readonly hydrated: boolean;
    /** FR-003: the phrase remembered just before, so "moo" can be replaced by "moon". */
    readonly lastRemembered: { readonly phrase: string; readonly at: number } | null;
    /** The suggestion panel is open: phrases from the account and other tabs wait (sync FR-010). */
    readonly suggestionsOpen: boolean;
    /** PWA FR-015 (changed 2026-12-06): the user interacted with the panel since it opened. */
    readonly suggestionsUsed: boolean;
    /**
     * Sync FR-010 (changed 2026-12-04): phrases from the account stored but not shown yet — the storage
     * holds the entries with these applied (`selectStoredEntries`), so the other tabs are never held back.
     */
    readonly heldRemote: RemoteHistory | null;
}

export const initialHistoryState: HistoryState = historyAdapter.getInitialState({
    hydrated: false,
    lastRemembered: null,
    suggestionsOpen: false,
    suggestionsUsed: false,
    heldRemote: null,
});

/** Sync FR-009, FR-011: phrases from the account, as given — no cap, no prefix rule; the account applied them. */
export function withRemote(state: HistoryState, { upserts, removals }: RemoteHistory): HistoryState {
    const entries = upserts.map((entry): RememberedQuery => ({ ...entry, words: splitWords(entry.phrase) }));
    const removed = new Set(removals);
    const lastRemembered =
        state.lastRemembered && removed.has(state.lastRemembered.phrase) ? null : state.lastRemembered;
    return historyAdapter.removeMany([...removals], historyAdapter.upsertMany(entries, { ...state, lastRemembered }));
}

/** A reducer cannot inject; the two limits arrive through this factory (plan § Reducer rules). */
export function createHistoryReducer(
    config: Pick<HistoryConfig, 'maxEntries' | 'prefixWindowMs'>,
): ActionReducer<HistoryState, Action> {
    const leastRecentlyUsed = (state: HistoryState, keep: string): string | null => {
        let oldest: RememberedQuery | null = null;
        for (const id of state.ids) {
            const entry = state.entities[id];
            if (!entry || entry.phrase === keep) continue;
            if (!oldest || entry.lastUsedAt < oldest.lastUsedAt) oldest = entry;
        }
        return oldest?.phrase ?? null;
    };

    return createReducer<HistoryState>(
        initialHistoryState,

        // FR-004 holds at hydration too: a profile over the cap keeps its most recently used entries, in order.
        on(historyActions.hydrated, (state, { entries }): HistoryState =>
            historyAdapter.setAll(keepMostRecentlyUsed(entries, config.maxEntries), {
                ...state,
                hydrated: true,
                lastRemembered: null,
                // A whole copy replaces what was held: a stored one already holds it, a new one is not its.
                heldRemote: null,
            }),
        ),

        on(historyActions.remembered, (state, { phrase, matchCount, at }): HistoryState => {
            // FR-003: "moo" remembered a moment ago, used once, goes when "moon" follows — whether
            // "moon" is new or already remembered (changed 2026-12-03).
            const previous = state.lastRemembered;
            const previousEntry = previous ? state.entities[previous.phrase] : undefined;
            const replacesPrevious =
                previous !== null &&
                previousEntry !== undefined &&
                previousEntry.useCount === 1 &&
                phrase !== previous.phrase &&
                phrase.startsWith(previous.phrase) &&
                at - previous.at < config.prefixWindowMs;
            let next = replacesPrevious ? historyAdapter.removeOne(previous.phrase, state) : state;

            const existing = next.entities[phrase];
            if (existing) {
                return historyAdapter.updateOne(
                    {
                        id: phrase,
                        changes: { useCount: existing.useCount + 1, lastUsedAt: at, lastMatchCount: matchCount },
                    },
                    { ...next, lastRemembered: { phrase, at } },
                );
            }

            next = historyAdapter.addOne(
                {
                    phrase,
                    words: splitWords(phrase),
                    firstUsedAt: at,
                    lastUsedAt: at,
                    useCount: 1,
                    openCount: 0,
                    lastMatchCount: matchCount,
                },
                { ...next, lastRemembered: { phrase, at } },
            );

            // FR-004: least recently used first, never the one just added.
            while (next.ids.length > config.maxEntries) {
                const victim = leastRecentlyUsed(next, phrase);
                if (victim === null) break;
                next = historyAdapter.removeOne(victim, next);
            }
            return next;
        }),

        on(historyActions.imageOpened, (state, { phrase, at }): HistoryState => {
            const existing = state.entities[phrase];
            if (!existing) return state;
            return historyAdapter.updateOne(
                { id: phrase, changes: { openCount: existing.openCount + 1, lastUsedAt: at } },
                state,
            );
        }),

        // Spec Edge Cases: the source stopped matching — the record stays, its use count untouched.
        on(historyActions.matchesLost, (state, { phrase, at, used }): HistoryState => {
            const existing = state.entities[phrase];
            if (!existing) return state;
            // FR-014 (changed 2026-12-03): a chosen phrase is a use even when it finds nothing.
            const changes = used
                ? { lastMatchCount: 0, useCount: existing.useCount + 1, lastUsedAt: at }
                : { lastMatchCount: 0 };
            return historyAdapter.updateOne({ id: phrase, changes }, state);
        }),

        on(historyActions.removed, (state, { phrase }): HistoryState =>
            historyAdapter.removeOne(phrase, {
                ...state,
                lastRemembered: state.lastRemembered?.phrase === phrase ? null : state.lastRemembered,
            }),
        ),

        on(historyActions.cleared, (state): HistoryState =>
            historyAdapter.removeAll({ ...state, lastRemembered: null }),
        ),

        // Sync FR-009, FR-011: shown as given; what was held is shown with them (FR-010).
        on(historyActions.remoteApplied, (state, remote): HistoryState => ({
            ...withRemote(state, remote),
            heldRemote: null,
        })),
        on(historyActions.remoteHeld, (state, remote): HistoryState => ({ ...state, heldRemote: remote })),

        on(historyActions.suggestionsToggled, (state, { open }): HistoryState =>
            state.suggestionsOpen === open ? state : { ...state, suggestionsOpen: open, suggestionsUsed: false },
        ),
        on(historyActions.suggestionsUsed, (state): HistoryState =>
            state.suggestionsOpen && !state.suggestionsUsed ? { ...state, suggestionsUsed: true } : state,
        ),
    );
}

export const historyReducer = createHistoryReducer(DEFAULT_HISTORY_CONFIG);
