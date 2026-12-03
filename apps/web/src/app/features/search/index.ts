// The public entry of the search domain (root CLAUDE.md → Architecture rules).
// Other domains import from here and nowhere deeper.
export type { SearchBatch, SearchImage, SearchResult } from './data/search.models';
export { normalisePhrase } from './data/phrase';
export { SEARCH_ROUTES } from './search.routes';
export { searchActions } from './state/search.actions';
export { selectPhrase, selectResultById } from './state/search.selectors';
export type { RememberedQuery, Suggestion } from './data/history.models';
export { historyActions } from './state/history.actions';
export { HISTORY_FEATURE_KEY, historyReducer } from './state/history.reducer';
export { historyEffects } from './state/history.effects';
