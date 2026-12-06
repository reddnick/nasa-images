import { InjectionToken } from '@angular/core';

/**
 * Every limit of the Offline Store in one place (docs/specs/platform/pwa/plan.md
 * «Core», «Configuration»), so tests can shrink them — User Story 6 fills a
 * 1 MB store — and the code never hard-codes a number.
 */
export interface OfflineConfig {
    /** FR-026: saved results and images together stay under this many bytes. */
    readonly limitBytes: number;
    /** FR-008: saved results are kept for this many most recently used history phrases. */
    readonly resultsKept: number;
    /** FR-008: saved results older than this are never shown and are removed. */
    readonly resultsMaxAgeMs: number;
    /** FR-011: the same-origin API route that passes a NASA asset through for saving (ADR-0012). */
    readonly imageProxyBase: string;
}

export const DEFAULT_OFFLINE_CONFIG: OfflineConfig = {
    limitBytes: 50 * 1024 * 1024,
    resultsKept: 20,
    resultsMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
    imageProxyBase: '/api/v1/image-assets',
};

export const OFFLINE_CONFIG = new InjectionToken<OfflineConfig>('OFFLINE_CONFIG', {
    providedIn: 'root',
    factory: () => DEFAULT_OFFLINE_CONFIG,
});
