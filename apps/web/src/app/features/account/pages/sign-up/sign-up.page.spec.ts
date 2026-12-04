import { DOCUMENT } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { accountError } from '../../data/account-errors';
import { ACCOUNT_MESSAGES } from '../../data/account-messages';
import { accountActions } from '../../state/account.actions';
import { ACCOUNT_FEATURE_KEY, AccountState, initialAccountState, Operation } from '../../state/account.reducer';

import { SignUpPage } from './sign-up.page';

const SIGNED_OUT: AccountState = { ...initialAccountState, session: { status: 'signed-out', reason: 'none' } };

describe('SignUpPage', () => {
    let store: MockStore;
    let fixture: ComponentFixture<SignUpPage>;

    async function render(): Promise<HTMLElement> {
        TestBed.configureTestingModule({
            imports: [SignUpPage],
            providers: [
                provideRouter([]),
                provideMockStore({ initialState: { [ACCOUNT_FEATURE_KEY]: SIGNED_OUT } }),
                { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
            ],
        });
        store = TestBed.inject(MockStore);
        fixture = TestBed.createComponent(SignUpPage);
        TestBed.inject(DOCUMENT).body.appendChild(fixture.nativeElement as HTMLElement);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    async function setOperation(signUp: Operation): Promise<void> {
        store.setState({ [ACCOUNT_FEATURE_KEY]: { ...SIGNED_OUT, signUp } });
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
    const submit = async (host: HTMLElement): Promise<void> => {
        host.querySelector('form')?.dispatchEvent(new Event('submit'));
        await fixture.whenStable();
    };

    it('FR-006: next to the submit button it says creating the account accepts the policy, with no checkbox', async () => {
        const host = await render();
        const form = host.querySelector('form');
        expect(form?.textContent).toContain('By creating an account you accept the');
        expect(form?.querySelector('input[type="checkbox"]')).toBeNull();
        const policy = [...host.querySelectorAll('a')].find(link => link.getAttribute('href') === '/privacy');
        expect(policy?.getAttribute('target')).toBe('_blank');
        expect(policy?.textContent).toMatch(/opens in a new tab/);
    });

    it('FR-014: states that a forgotten password cannot be recovered, and links to sign-in', async () => {
        const host = await render();
        expect(host.textContent).toMatch(/cannot be recovered/);
        expect([...host.querySelectorAll('a')].map(link => link.getAttribute('href'))).toContain('/account/sign-in');
    });

    it('FR-003: the password rule is the hint and new-password is the autocomplete', async () => {
        const host = await render();
        expect(input(host, 'sign-up-password').getAttribute('autocomplete')).toBe('new-password');
        expect(host.textContent).toContain(ACCOUNT_MESSAGES.passwordRuleHint);
    });

    it('FR-003: a short password is named before anything is sent', async () => {
        const host = await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        type(host, 'sign-up-email', 'ann@example.com');
        type(host, 'sign-up-password', '1234567');
        await submit(host);
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(ACCOUNT_MESSAGES.passwordTooShort);
        expect(dispatch).not.toHaveBeenCalledWith(
            expect.objectContaining({ type: accountActions.signUpSubmitted.type }),
        );
    });

    it('FR-001: a valid form submits the email and the password as typed', async () => {
        const host = await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        type(host, 'sign-up-email', 'ann@example.com');
        type(host, 'sign-up-password', ' a long secret ');
        await submit(host);
        expect(dispatch).toHaveBeenCalledWith(
            accountActions.signUpSubmitted({ email: 'ann@example.com', password: ' a long secret ', returnUrl: null }),
        );
    });

    it('loading: busy, read-only, cancellable', async () => {
        const host = await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        await setOperation({ status: 'pending' });
        expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
        expect(input(host, 'sign-up-password').readOnly).toBe(true);
        [...host.querySelectorAll('button')].find(button => button.textContent?.includes('Cancel'))?.click();
        expect(dispatch).toHaveBeenCalledWith(accountActions.signUpCancelled());
    });

    it('FR-003: a common password is named on the password field after the server refuses it', async () => {
        const host = await render();
        type(host, 'sign-up-password', 'password123');
        await setOperation({
            status: 'failed',
            error: {
                ...accountError('password-too-common', ACCOUNT_MESSAGES.passwordTooCommon),
                fieldIssues: [{ field: 'password', message: ACCOUNT_MESSAGES.passwordTooCommon }],
            },
        });
        expect(host.querySelector('mat-error')?.textContent).toContain(ACCOUNT_MESSAGES.passwordTooCommon);
        expect(input(host, 'sign-up-password').value).toBe('password123');
    });

    it('FR-004, FR-019: a refused sign-up shows the generic message only', async () => {
        const host = await render();
        await setOperation({
            status: 'failed',
            error: accountError('sign-up-refused', ACCOUNT_MESSAGES.signUpRefused),
        });
        const alert = host.querySelector('[role="alert"]')?.textContent ?? '';
        expect(alert).toContain('We could not create an account with these details.');
        expect(alert).not.toMatch(/registered|exists/i);
    });

    it('FR-005: the form never asks for or mentions an email confirmation', async () => {
        const host = await render();
        expect(host.textContent).not.toMatch(/confirm|verif|check your (email|inbox)|we (will )?send/i);
        expect(host.querySelectorAll('input')).toHaveLength(2);
    });

    it('edge case, cookies blocked (changed 2026-12-04): says the account was created, links to sign-in, and drops the form', async () => {
        const host = await render();
        await setOperation({
            status: 'failed',
            error: accountError('cookies-blocked', ACCOUNT_MESSAGES.createdCookiesBlocked),
        });
        expect(host.textContent).toContain('Your account was created');
        expect(host.textContent).toContain('Allow cookies for this site');
        const signIn = [...host.querySelectorAll('a')].find(link => link.textContent?.trim() === 'Sign in');
        expect(signIn?.getAttribute('href')).toBe('/account/sign-in');
        expect(host.querySelector('form')).toBeNull();
    });

    it('leaving the page resets its operation', async () => {
        await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        fixture.destroy();
        expect(dispatch).toHaveBeenCalledWith(accountActions.operationReset({ operation: 'signUp' }));
    });
});
