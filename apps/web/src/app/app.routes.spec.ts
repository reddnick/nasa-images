import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideStore, Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';

import { routes } from './app.routes';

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
