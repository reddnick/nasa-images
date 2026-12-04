import { DOCUMENT } from '@angular/common';
import { ApplicationRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { accountError } from '../../data/account-errors';
import { ACCOUNT_MESSAGES, tooManyAttemptsMessage } from '../../data/account-messages';
import { accountActions } from '../../state/account.actions';
import { ACCOUNT_FEATURE_KEY, AccountState, initialAccountState, Operation } from '../../state/account.reducer';

import { SignInPage } from './sign-in.page';

const SIGNED_OUT: AccountState = { ...initialAccountState, session: { status: 'signed-out', reason: 'none' } };

describe('SignInPage', () => {
    let store: MockStore;
    let fixture: ComponentFixture<SignInPage>;

    async function render(state: AccountState = SIGNED_OUT, returnUrl: string | null = null): Promise<HTMLElement> {
        TestBed.configureTestingModule({
            imports: [SignInPage],
            providers: [
                provideRouter([]),
                provideMockStore({ initialState: { [ACCOUNT_FEATURE_KEY]: state } }),
                {
                    provide: ActivatedRoute,
                    useValue: { snapshot: { queryParamMap: convertToParamMap(returnUrl ? { returnUrl } : {}) } },
                },
            ],
        });
        store = TestBed.inject(MockStore);
        fixture = TestBed.createComponent(SignInPage);
        TestBed.inject(DOCUMENT).body.appendChild(fixture.nativeElement as HTMLElement);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    async function setOperation(signIn: Operation, extra: Partial<AccountState> = {}): Promise<void> {
        store.setState({ [ACCOUNT_FEATURE_KEY]: { ...SIGNED_OUT, signIn, ...extra } });
        await fixture.whenStable();
    }

    afterEach(() => (fixture?.nativeElement as HTMLElement | undefined)?.remove());

    const input = (host: HTMLElement, id: string): HTMLInputElement => {
        const element = host.querySelector<HTMLInputElement>(`#${id}`);
        if (!element) throw new Error(`no #${id}`);
        return element;
    };
    const type = (host: HTMLElement, id: string, value: string): void => {
        input(host, id).value = value;
        input(host, id).dispatchEvent(new Event('input'));
    };
    const button = (host: HTMLElement, text: string): HTMLButtonElement | undefined =>
        [...host.querySelectorAll('button')].find(candidate => candidate.textContent?.includes(text));
    const submit = async (host: HTMLElement): Promise<void> => {
        host.querySelector('form')?.dispatchEvent(new Event('submit'));
        await fixture.whenStable();
    };

    it('idle: an empty form with its labels, the forgotten-password note, sign-up and policy links', async () => {
        const host = await render();
        expect(host.querySelector('h1')?.textContent).toContain('Sign in');
        expect(input(host, 'sign-in-email').getAttribute('autocomplete')).toBe('username');
        expect(input(host, 'sign-in-password').getAttribute('autocomplete')).toBe('current-password');
        expect(host.querySelector('details summary')?.textContent).toContain('Forgot your password?');
        expect(host.querySelector('details')?.textContent).toMatch(/cannot be recovered/);
        const links = [...host.querySelectorAll('a')].map(link => link.getAttribute('href'));
        expect(links).toContain('/account/sign-up');
        expect(links).toContain('/privacy');
    });

    it('SC-008: focus moves to the heading when the page opens', async () => {
        const host = await render();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(TestBed.inject(DOCUMENT).activeElement).toBe(host.querySelector('h1'));
    });

    it('FR-002: an invalid email is named on submit and nothing is sent', async () => {
        const host = await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        type(host, 'sign-in-email', 'ann');
        type(host, 'sign-in-password', 'secret');
        await submit(host);
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(ACCOUNT_MESSAGES.emailInvalid);
        expect(dispatch).not.toHaveBeenCalledWith(
            expect.objectContaining({ type: accountActions.signInSubmitted.type }),
        );
    });

    it('QA re-test 2026-12-04: after an empty submit, typing keeps focus in the field and the summary as it was', async () => {
        const host = await render();
        await submit(host);
        const alert = host.querySelector('[role="alert"]');
        expect(TestBed.inject(DOCUMENT).activeElement).toBe(alert);
        const summaryText = alert?.textContent;

        input(host, 'sign-in-email').focus();
        for (const value of ['a', 'ab', 'abc', 'abcd']) {
            type(host, 'sign-in-email', value);
            await fixture.whenStable();
            expect(TestBed.inject(DOCUMENT).activeElement).toBe(input(host, 'sign-in-email'));
        }
        expect(host.querySelector('[role="alert"]')?.textContent).toBe(summaryText);
    });

    it('FR-007: a valid form submits the email, the password and the returnUrl', async () => {
        const host = await render(SIGNED_OUT, '/account');
        const dispatch = vi.spyOn(store, 'dispatch');
        type(host, 'sign-in-email', 'Ann@Example.com');
        type(host, 'sign-in-password', ' secret ');
        await submit(host);
        expect(dispatch).toHaveBeenCalledWith(
            accountActions.signInSubmitted({ email: 'Ann@Example.com', password: ' secret ', returnUrl: '/account' }),
        );
    });

    it('loading: the form is busy, read-only and can be cancelled', async () => {
        const host = await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        await setOperation({ status: 'pending' });
        expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
        expect(input(host, 'sign-in-email').readOnly).toBe(true);
        expect(button(host, 'Signing in')?.disabled).toBe(true);
        button(host, 'Cancel')?.click();
        expect(dispatch).toHaveBeenCalledWith(accountActions.signInCancelled());
    });

    it('FR-012: a refusal shows the one generic message and clears the password', async () => {
        const host = await render();
        type(host, 'sign-in-email', 'ann@example.com');
        type(host, 'sign-in-password', 'wrong one');
        await submit(host);
        await setOperation({ status: 'pending' });
        await setOperation({
            status: 'failed',
            error: accountError('invalid-credentials', ACCOUNT_MESSAGES.invalidCredentials),
        });
        const alert = host.querySelector('[role="alert"]')?.textContent;
        expect(alert).toContain('The email or the password is not correct.');
        // e2e finding: the emptied field must not turn the summary into a client error.
        expect(alert).not.toContain(ACCOUNT_MESSAGES.passwordRequired);
        expect(input(host, 'sign-in-password').value).toBe('');
        expect(input(host, 'sign-in-email').value).toBe('ann@example.com');
    });

    it('FR-022: "unavailable" says so and the same button retries', async () => {
        const host = await render();
        await setOperation({ status: 'failed', error: accountError('unavailable', ACCOUNT_MESSAGES.unavailable) });
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(ACCOUNT_MESSAGES.unavailable);
        expect(button(host, 'Sign in')?.disabled).toBe(false);
    });

    it('FR-011: too many attempts disables the button with a countdown, then re-enables it', async () => {
        const host = await render();
        // Only the countdown's clock is faked: Angular's own scheduling keeps real timeouts.
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        try {
            await setOperation({
                status: 'failed',
                error: { ...accountError('too-many-attempts', tooManyAttemptsMessage(3)), retryAfterSeconds: 3 },
            });
            await vi.advanceTimersByTimeAsync(0);
            await fixture.whenStable();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('Try again in 3 seconds.');
            expect(button(host, 'Try again in 3 s')?.disabled).toBe(true);
            await vi.advanceTimersByTimeAsync(1000);
            await fixture.whenStable();
            expect(button(host, 'Try again in 2 s')?.disabled).toBe(true);
            await vi.advanceTimersByTimeAsync(2000);
            await fixture.whenStable();
            expect(button(host, 'Sign in')?.disabled).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('FR-008, sync FR-017: after an expired session the page says why sign-in is asked again', async () => {
        const host = await render({ ...SIGNED_OUT, session: { status: 'signed-out', reason: 'session-expired' } });
        expect(host.querySelector('[role="status"]')?.textContent).toContain(ACCOUNT_MESSAGES.sessionExpired);
    });

    it('leaving the page resets its operation, so an old error never greets a new visit', async () => {
        await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        fixture.destroy();
        expect(dispatch).toHaveBeenCalledWith(accountActions.operationReset({ operation: 'signIn' }));
    });
});
