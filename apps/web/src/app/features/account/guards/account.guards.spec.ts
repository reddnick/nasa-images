import { EnvironmentInjector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
    ActivatedRouteSnapshot,
    GuardResult,
    MaybeAsync,
    provideRouter,
    Router,
    RouterStateSnapshot,
} from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { firstValueFrom, isObservable, Observable } from 'rxjs';

import { accountError } from '../data/account-errors';
import { Session } from '../state/account.reducer';
import { selectSession } from '../state/account.selectors';

import { signedInGuard } from './signed-in.guard';
import { signedOutGuard } from './signed-out.guard';

const SIGNED_IN: Session = {
    status: 'signed-in',
    account: {
        id: 'a1',
        email: 'ann@example.com',
        createdAt: '2026-12-03T10:00:00.000Z',
        lastSignInAt: '2026-12-03T10:00:00.000Z',
    },
};

describe('account guards', () => {
    let store: MockStore;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideRouter([]), provideMockStore()] });
        store = TestBed.inject(MockStore);
    });

    afterEach(() => store.resetSelectors());

    function run(guard: typeof signedInGuard, url = '/account'): Observable<GuardResult> {
        const result: MaybeAsync<GuardResult> = runInInjectionContext(TestBed.inject(EnvironmentInjector), () =>
            guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
        );
        if (!isObservable(result)) throw new Error('expected an observable guard result');
        return result;
    }

    const serialise = (result: GuardResult): string | boolean =>
        typeof result === 'boolean'
            ? result
            : TestBed.inject(Router).serializeUrl(result as Parameters<Router['serializeUrl']>[0]);

    describe('signedInGuard', () => {
        it('FR-009: lets a signed-in user in', async () => {
            store.overrideSelector(selectSession, SIGNED_IN);
            expect(await firstValueFrom(run(signedInGuard))).toBe(true);
        });

        it('sends a signed-out user to sign in, and back here afterwards', async () => {
            store.overrideSelector(selectSession, { status: 'signed-out', reason: 'none' });
            expect(serialise(await firstValueFrom(run(signedInGuard)))).toBe('/account/sign-in?returnUrl=%2Faccount');
        });

        it('FR-022: lets the page render its error state when the service is unavailable', async () => {
            store.overrideSelector(selectSession, { status: 'unavailable', error: accountError('unavailable', 'x') });
            expect(await firstValueFrom(run(signedInGuard))).toBe(true);
        });

        it('FR-008: waits while the session is still being checked', async () => {
            const selector = store.overrideSelector(selectSession, { status: 'checking' });
            let settled: GuardResult | undefined;
            const done = firstValueFrom(run(signedInGuard)).then(result => (settled = result));
            await Promise.resolve();
            expect(settled).toBeUndefined();
            selector.setResult(SIGNED_IN);
            store.refreshState();
            await done;
            expect(settled).toBe(true);
        });
    });

    describe('signedOutGuard', () => {
        it('sends a signed-in user from the forms to the account page', async () => {
            store.overrideSelector(selectSession, SIGNED_IN);
            expect(serialise(await firstValueFrom(run(signedOutGuard, '/account/sign-in')))).toBe('/account');
        });

        it.each<Session>([
            { status: 'signed-out', reason: 'none' },
            { status: 'unavailable', error: accountError('unavailable', 'x') },
        ])('lets the forms open when %o', async session => {
            store.overrideSelector(selectSession, session);
            expect(await firstValueFrom(run(signedOutGuard, '/account/sign-in'))).toBe(true);
        });
    });
});
