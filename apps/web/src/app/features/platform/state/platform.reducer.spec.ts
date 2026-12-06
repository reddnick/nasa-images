import { Action } from '@ngrx/store';

import { platformActions } from './platform.actions';
import { initialPlatformState, PlatformState, platformReducer } from './platform.reducer';

const reduce = (...actions: Action[]): PlatformState =>
    actions.reduce((state, action) => platformReducer(state, action), initialPlatformState);

describe('platform reducer', () => {
    it('starts online, with no update, and not yet knowing whether updates are supported', () => {
        expect(reduce()).toEqual({ isSupported: false, online: true, update: { status: 'current' } });
    });

    it('FR-020: whether this browser runs the worker is recorded at start', () => {
        expect(reduce(platformActions.started({ isSupported: true })).isSupported).toBe(true);
    });

    it('FR-019: follows the connection', () => {
        expect(reduce(platformActions.connectionChanged({ online: false })).online).toBe(false);
        expect(
            reduce(
                platformActions.connectionChanged({ online: false }),
                platformActions.connectionChanged({ online: true }),
            ).online,
        ).toBe(true);
    });

    it('FR-014: a ready version shows the notice; a newer ready version replaces it', () => {
        expect(reduce(platformActions.versionReady({ version: 'a' })).update).toEqual({
            status: 'available',
            version: 'a',
        });
        expect(
            reduce(platformActions.versionReady({ version: 'a' }), platformActions.versionReady({ version: 'b' }))
                .update,
        ).toEqual({ status: 'available', version: 'b' });
    });

    it('QA 2026-12-06 BUG 3: a check that finds the server serving another version takes the notice away', () => {
        const shown = reduce(platformActions.versionReady({ version: 'b' }));
        expect(platformReducer(shown, platformActions.versionServed({ version: 'a' })).update).toEqual({
            status: 'current',
        });
        expect(platformReducer(shown, platformActions.versionServed({ version: 'b' }))).toBe(shown);
        const switching = reduce(platformActions.versionReady({ version: 'b' }), platformActions.reloadClicked());
        expect(platformReducer(switching, platformActions.versionServed({ version: 'a' }))).toBe(switching);
    });

    it('FR-014: a version dismissed before never shows the notice again', () => {
        expect(reduce(platformActions.versionAlreadyDismissed({ version: 'a' })).update).toEqual({
            status: 'dismissed',
            version: 'a',
        });
    });

    it('FR-014: dismissing hides the notice for that version, here and in the other tabs', () => {
        const available = reduce(platformActions.versionReady({ version: 'a' }));
        expect(platformReducer(available, platformActions.noticeDismissed()).update).toEqual({
            status: 'dismissed',
            version: 'a',
        });
        expect(platformReducer(available, platformActions.noticeDismissedElsewhere({ version: 'a' })).update).toEqual({
            status: 'dismissed',
            version: 'a',
        });
        expect(platformReducer(available, platformActions.noticeDismissedElsewhere({ version: 'b' }))).toBe(available);
    });

    it('FR-014, FR-016: Reload, another tab, a newer build or a broken version all start the switch, once', () => {
        const available = reduce(platformActions.versionReady({ version: 'a' }));
        expect(platformReducer(available, platformActions.reloadClicked()).update).toEqual({
            status: 'switching',
            reason: 'reload',
        });
        const switching = reduce(platformActions.switchRequested({ reason: 'other-tab' }));
        expect(switching.update).toEqual({ status: 'switching', reason: 'other-tab' });
        expect(platformReducer(switching, platformActions.switchRequested({ reason: 'unrecoverable' }))).toBe(
            switching,
        );
        expect(platformReducer(switching, platformActions.versionReady({ version: 'b' }))).toBe(switching);
    });

    it('FR-014: Reload means nothing without a version to switch to', () => {
        expect(platformReducer(initialPlatformState, platformActions.reloadClicked())).toBe(initialPlatformState);
    });
});
