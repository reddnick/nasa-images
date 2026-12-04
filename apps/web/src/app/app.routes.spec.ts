import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideStore, Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';

import { routes } from './app.routes';
import { DeviceCopyGate } from './core/auth/device-copy-gate';
import { ACCOUNT_PROVIDERS } from './features/account';
import { selectAllEntries } from './features/search';

/** The feature keys registered in the root store at the moment of asking. */
async function featureKeys(): Promise<string[]> {
    const state = await firstValueFrom(TestBed.inject(Store));
    return Object.keys(state as object).sort();
}

describe('app routes (sync plan «Registration»)', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [provideRouter(routes), provideStore(), provideHttpClient(), provideHttpClientTesting()],
        });
    });

    it.each(['/search', '/privacy'])(
        'sync FR-021, FR-022: %s runs with the history, the annotations and sync around it',
        async url => {
            await RouterTestingHarness.create(url);
            expect(await featureKeys()).toEqual(expect.arrayContaining(['annotations', 'history', 'sync']));
        },
    );

    it('the root still opens the search', async () => {
        const harness = await RouterTestingHarness.create('/');
        expect(harness.routeNativeElement).not.toBeNull();
        expect(TestBed.inject(Router).url).toBe('/search');
    });
});

describe('app routes — the account copy waits for the session (sync FR-017, changed 2026-12-04)', () => {
    afterEach(() => localStorage.clear());

    it("an account's copy in the profile is not shown before the session is known", async () => {
        localStorage.setItem(
            'nasa-search.sync.v1',
            JSON.stringify({
                version: 1,
                owner: 'acc-1',
                cursor: 3,
                phase: 'ready',
                status: { status: 'up-to-date' },
                lastSuccessAt: null,
                quotaNoticeShown: false,
            }),
        );
        const moon = { phrase: 'moon', firstUsedAt: 1, lastUsedAt: 2, useCount: 1, openCount: 0, lastMatchCount: 5 };
        localStorage.setItem('nasa-search.history.v1', JSON.stringify({ version: 1, entries: [moon] }));
        TestBed.configureTestingModule({
            providers: [
                provideRouter(routes),
                provideStore(),
                ACCOUNT_PROVIDERS,
                provideHttpClient(),
                provideHttpClientTesting(),
            ],
        });
        await RouterTestingHarness.create('/search');
        const store = TestBed.inject(Store);
        // The session check is never answered here: the session stays unknown.
        expect(await firstValueFrom(store.select(selectAllEntries))).toEqual([]);
        TestBed.inject(DeviceCopyGate).release();
        expect((await firstValueFrom(store.select(selectAllEntries))).map(entry => entry.phrase)).toEqual(['moon']);
    });
});
