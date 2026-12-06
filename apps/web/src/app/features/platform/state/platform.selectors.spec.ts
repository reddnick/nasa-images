import { PlatformState } from './platform.reducer';
import {
    selectIsOfflineIndicatorShown,
    selectUpdateBlocked,
    selectUpdateNotice,
    PLATFORM_FEATURE_KEY,
} from './platform.selectors';

const state = (platform: Partial<PlatformState>): PlatformState => ({
    isSupported: true,
    online: true,
    update: { status: 'current' },
    ...platform,
});

describe('platform selectors', () => {
    it('FR-019: offline, the platform indicator shows only when sync shows nothing', () => {
        expect(selectIsOfflineIndicatorShown.projector(true, false)).toBe(false);
        expect(selectIsOfflineIndicatorShown.projector(false, false)).toBe(true);
        expect(selectIsOfflineIndicatorShown.projector(false, true)).toBe(false);
    });

    it('FR-019: before the platform state exists, the device counts as online', () => {
        expect(selectIsOfflineIndicatorShown({})).toBe(false);
    });

    it('FR-014: the notice shows a ready version, or that the switch waits; nothing otherwise', () => {
        const notice = (platform: Partial<PlatformState>): unknown =>
            selectUpdateNotice({ [PLATFORM_FEATURE_KEY]: state(platform) });
        expect(notice({})).toBeNull();
        expect(notice({ update: { status: 'available', version: 'a' } })).toEqual({ kind: 'available' });
        expect(notice({ update: { status: 'dismissed', version: 'a' } })).toBeNull();
        expect(notice({ update: { status: 'switching', reason: 'reload' } })).toEqual({ kind: 'switching' });
        expect(selectUpdateNotice({})).toBeNull();
    });

    it('FR-020: a browser without the worker never shows an update notice', () => {
        expect(
            selectUpdateNotice({
                [PLATFORM_FEATURE_KEY]: state({ isSupported: false, update: { status: 'available', version: 'a' } }),
            }),
        ).toBeNull();
    });

    it('FR-015: a gesture, open suggestions, an account form being sent or held account records each block the switch', () => {
        expect(selectUpdateBlocked.projector(false, false, false, false, false)).toBe(false);
        expect(selectUpdateBlocked.projector(true, false, false, false, false)).toBe(true);
        expect(selectUpdateBlocked.projector(false, true, false, false, false)).toBe(true);
        expect(selectUpdateBlocked.projector(false, false, true, false, false)).toBe(true);
        expect(selectUpdateBlocked.projector(false, false, false, true, false)).toBe(true);
    });

    it('QA 2026-12-06 SPEC-GAP: an open viewer is focused work — the switch waits until it closes', () => {
        expect(selectUpdateBlocked.projector(false, false, false, false, true)).toBe(true);
    });
});
