import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideStore, Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';

import { routes } from './app.routes';
import { DeviceCopyGate } from './core/auth/device-copy-gate';
import { ACCOUNT_PROVIDERS } from './features/account';
import { searchActions, selectAllEntries, selectPhrase } from './features/search';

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
        'sync FR-021, FR-022, PWA plan «Web»: %s runs with the history, the annotations, sync and the platform around it',
        async url => {
            await RouterTestingHarness.create(url);
            expect(await featureKeys()).toEqual(expect.arrayContaining(['annotations', 'history', 'sync', 'platform']));
        },
    );

    it('platform/prerender FR-003: the root draws the search page at its own address — no redirect', async () => {
        const harness = await RouterTestingHarness.create('/');
        expect(harness.routeNativeElement?.localName).toBe('app-search-page');
        expect(TestBed.inject(Router).url).toBe('/');
    });

    it('platform/prerender FR-003: /search draws the same page', async () => {
        const harness = await RouterTestingHarness.create('/search');
        expect(harness.routeNativeElement?.localName).toBe('app-search-page');
        expect(TestBed.inject(Router).url).toBe('/search');
    });

    it('platform/prerender FR-003, typeahead FR-021: both addresses share one search state and one set of effects', async () => {
        const harness = await RouterTestingHarness.create('/');
        const store = TestBed.inject(Store);
        store.dispatch(searchActions.inputChanged({ raw: 'moon', immediate: true }));
        await harness.navigateByUrl('/search');
        expect(await firstValueFrom(store.select(selectPhrase))).toBe('moon');

        store.dispatch(searchActions.inputChanged({ raw: 'mars', immediate: true }));
        const backend = TestBed.inject(HttpTestingController);
        // One search per phrase: effects registered on two sibling routes would search twice.
        expect(
            backend.match(request => request.url.includes('/search') && request.params.get('q') === 'mars'),
        ).toHaveLength(1);
    });
});

describe('app routes — an unknown address (typeahead FR-028, changed 2026-12-06)', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [provideRouter(routes), provideStore(), provideHttpClient(), provideHttpClientTesting()],
        });
    });

    it.each(['/nope', '/search/extra', '/account/nope'])(
        'FR-028: %s draws the page-not-found page and keeps the address — no redirect',
        async url => {
            const harness = await RouterTestingHarness.create(url);
            expect(harness.routeNativeElement?.localName).toBe('app-not-found-page');
            expect(TestBed.inject(Router).url).toBe(url);
        },
    );

    it('FR-028: the page has its own document title, and the search page sets its own again', async () => {
        const harness = await RouterTestingHarness.create('/nope');
        const title = TestBed.inject(Title);
        expect(title.getTitle()).toBe('Page not found · NASA Image Search');
        await harness.navigateByUrl('/search');
        expect(title.getTitle()).toBe('NASA Image Search');
    });

    it('sync FR-021, FR-022: the page runs with the history, the annotations and sync around it', async () => {
        await RouterTestingHarness.create('/nope');
        expect(await featureKeys()).toEqual(expect.arrayContaining(['annotations', 'history', 'sync']));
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
