import { TestBed } from '@angular/core/testing';
import { firstValueFrom, NEVER, Observable, of, Subject, throwError } from 'rxjs';

import { AppLogger } from '../logging/app-logger';

import { SignOutChecks } from './sign-out-checks';

describe('SignOutChecks', () => {
    let checks: SignOutChecks;
    let warn: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        warn = vi.fn();
        TestBed.configureTestingModule({ providers: [{ provide: AppLogger, useValue: { warn, error: vi.fn() } }] });
        checks = TestBed.inject(SignOutChecks);
    });

    it('FR-022: with nothing registered, sign-out goes ahead', async () => {
        await expect(firstValueFrom(checks.confirm())).resolves.toBe(true);
    });

    it('FR-022: a registered check that answers "wait" cancels the sign-out', async () => {
        checks.register(() => of(false));
        await expect(firstValueFrom(checks.confirm())).resolves.toBe(false);
    });

    it('FR-022: every check must agree; the first refusal stops the rest from asking', async () => {
        const second = vi.fn((): Observable<boolean> => of(true));
        checks.register(() => of(false));
        checks.register(second);

        await expect(firstValueFrom(checks.confirm())).resolves.toBe(false);
        expect(second).not.toHaveBeenCalled();
    });

    it('FR-022: checks ask one after another, never two dialogs at once', async () => {
        const firstAnswer = new Subject<boolean>();
        const second = vi.fn((): Observable<boolean> => of(true));
        checks.register(() => firstAnswer);
        checks.register(second);

        const answer = firstValueFrom(checks.confirm());
        expect(second).not.toHaveBeenCalled();
        firstAnswer.next(true);
        firstAnswer.complete();

        await expect(answer).resolves.toBe(true);
        expect(second).toHaveBeenCalledTimes(1);
    });

    it('FR-022: a check is asked only when someone subscribes, each time anew', async () => {
        const check = vi.fn((): Observable<boolean> => of(true));
        checks.register(check);

        const confirmation = checks.confirm();
        expect(check).not.toHaveBeenCalled();
        await firstValueFrom(confirmation);
        await firstValueFrom(confirmation);
        expect(check).toHaveBeenCalledTimes(2);
    });

    it('a removed check is no longer asked', async () => {
        const unregister = checks.register(() => of(false));
        unregister();
        await expect(firstValueFrom(checks.confirm())).resolves.toBe(true);
    });

    it('a check that fails lets the user leave and says so in the log — signing out is never blocked by a bug', async () => {
        checks.register(() => throwError(() => new Error('boom')));
        await expect(firstValueFrom(checks.confirm())).resolves.toBe(true);
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it('a check that completes without an answer counts as agreeing', async () => {
        checks.register(() => of());
        await expect(firstValueFrom(checks.confirm())).resolves.toBe(true);
    });

    it('a check that never answers keeps the sign-out waiting (the dialog is still open)', () => {
        checks.register(() => NEVER);
        const answer = vi.fn();
        const subscription = checks.confirm().subscribe(answer);
        expect(answer).not.toHaveBeenCalled();
        subscription.unsubscribe();
    });
});
