import { DOCUMENT } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { accountError } from '../../data/account-errors';
import { ACCOUNT_MESSAGES } from '../../data/account-messages';
import { Account } from '../../data/account.models';
import { accountActions } from '../../state/account.actions';
import { ACCOUNT_FEATURE_KEY, AccountState, initialAccountState } from '../../state/account.reducer';

import { AccountPage } from './account.page';

const ANN: Account = {
    id: 'a1',
    email: 'ann@example.com',
    createdAt: '2026-12-03T10:00:00.000Z',
    lastSignInAt: '2026-12-04T08:30:00.000Z',
};
const SIGNED_IN: AccountState = { ...initialAccountState, session: { status: 'signed-in', account: ANN } };

describe('AccountPage', () => {
    let store: MockStore;
    let fixture: ComponentFixture<AccountPage>;

    async function render(state: AccountState = SIGNED_IN): Promise<HTMLElement> {
        TestBed.configureTestingModule({
            imports: [AccountPage],
            providers: [provideRouter([]), provideMockStore({ initialState: { [ACCOUNT_FEATURE_KEY]: state } })],
        });
        store = TestBed.inject(MockStore);
        fixture = TestBed.createComponent(AccountPage);
        TestBed.inject(DOCUMENT).body.appendChild(fixture.nativeElement as HTMLElement);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    async function setState(extra: Partial<AccountState>): Promise<void> {
        store.setState({ [ACCOUNT_FEATURE_KEY]: { ...SIGNED_IN, ...extra } });
        await fixture.whenStable();
    }

    afterEach(() => (fixture?.nativeElement as HTMLElement | undefined)?.remove());

    const button = (host: HTMLElement, text: string): HTMLButtonElement => {
        const found = [...host.querySelectorAll('button')].find(candidate =>
            candidate.textContent?.trim().startsWith(text),
        );
        if (!found) throw new Error(`no button "${text}"`);
        return found;
    };
    const input = (host: HTMLElement, id: string): HTMLInputElement => {
        const element = host.querySelector<HTMLInputElement>(`#${id}`);
        if (!element) throw new Error(`no #${id}`);
        return element;
    };
    const type = (host: HTMLElement, id: string, value: string): void => {
        input(host, id).value = value;
        input(host, id).dispatchEvent(new Event('input'));
    };
    const section = (host: HTMLElement, heading: string): HTMLElement => {
        const found = [...host.querySelectorAll<HTMLElement>('section')].find(candidate =>
            candidate.querySelector('h2')?.textContent?.includes(heading),
        );
        if (!found) throw new Error(`no section "${heading}"`);
        return found;
    };

    it('loading: while the session is checked', async () => {
        const host = await render(initialAccountState);
        expect(host.querySelector('[role="status"]')?.textContent).toContain('Checking sign-in');
    });

    it('FR-022: unavailable shows an error with a retry that re-checks the session', async () => {
        const host = await render({
            ...initialAccountState,
            session: { status: 'unavailable', error: accountError('unavailable', ACCOUNT_MESSAGES.unavailable) },
        });
        const dispatch = vi.spyOn(store, 'dispatch');
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(ACCOUNT_MESSAGES.unavailable);
        button(host, 'Try again').click();
        expect(dispatch).toHaveBeenCalledWith(accountActions.sessionCheckRequested());
    });

    it('FR-009: shows the email it is signed in with, when it was created and last signed in', async () => {
        const host = await render();
        expect(host.querySelector('h1')?.textContent).toContain('Your account');
        expect(host.textContent).toContain('ann@example.com');
        expect(host.querySelector('time[datetime="2026-12-03T10:00:00.000Z"]')).not.toBeNull();
        expect(host.querySelector('time[datetime="2026-12-04T08:30:00.000Z"]')).not.toBeNull();
    });

    it('FR-023: links to the privacy policy', async () => {
        const host = await render();
        expect([...host.querySelectorAll('a')].map(link => link.getAttribute('href'))).toContain('/privacy');
    });

    it('FR-010: "Sign out" asks to sign out; a failure says this device is still signed in', async () => {
        const host = await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        button(host, 'Sign out').click();
        expect(dispatch).toHaveBeenCalledWith(accountActions.signOutRequested());
        await setState({
            signOut: { status: 'failed', error: accountError('unavailable', ACCOUNT_MESSAGES.unavailable) },
        });
        const alert = section(host, 'Sign out').querySelector('[role="alert"]')?.textContent;
        // Review finding 6: the reason of this failure, like every other section, and what it means here.
        expect(alert).toContain(ACCOUNT_MESSAGES.unavailable);
        expect(alert).toContain('This device is still signed in.');
    });

    it('FR-013: "Sign out of all other devices" is busy, then confirms', async () => {
        const host = await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        button(host, 'Sign out of all other devices').click();
        expect(dispatch).toHaveBeenCalledWith(accountActions.signOutOthersRequested());
        await setState({ signOutOthers: { status: 'pending' } });
        expect(section(host, 'Other devices').getAttribute('aria-busy')).toBe('true');
        expect(button(host, 'Signing out other devices').disabled).toBe(true);
        await setState({ signOutOthers: { status: 'succeeded' } });
        expect(section(host, 'Other devices').querySelector('[role="status"]')?.textContent).toContain(
            ACCOUNT_MESSAGES.signedOutOthers,
        );
    });

    describe('change password (FR-015)', () => {
        it('names a short new password before sending', async () => {
            const host = await render();
            const dispatch = vi.spyOn(store, 'dispatch');
            type(host, 'change-current-password', 'old secret');
            type(host, 'change-new-password', 'short');
            button(host, 'Change password').click();
            await fixture.whenStable();
            expect(section(host, 'Change password').querySelector('mat-error')?.textContent).toContain(
                ACCOUNT_MESSAGES.passwordTooShort,
            );
            expect(dispatch).not.toHaveBeenCalledWith(
                expect.objectContaining({ type: accountActions.passwordChangeSubmitted.type }),
            );
        });

        it('submits both passwords as typed, then confirms and clears the form', async () => {
            const host = await render();
            const dispatch = vi.spyOn(store, 'dispatch');
            type(host, 'change-current-password', 'old secret');
            type(host, 'change-new-password', ' new secret ');
            button(host, 'Change password').click();
            expect(dispatch).toHaveBeenCalledWith(
                accountActions.passwordChangeSubmitted({ currentPassword: 'old secret', newPassword: ' new secret ' }),
            );
            await setState({ changePassword: { status: 'pending' } });
            await setState({ changePassword: { status: 'succeeded' } });
            expect(section(host, 'Change password').querySelector('[role="status"]')?.textContent).toContain(
                ACCOUNT_MESSAGES.passwordChanged,
            );
            expect(input(host, 'change-current-password').value).toBe('');
            expect(input(host, 'change-new-password').value).toBe('');
        });

        it('a wrong current password is said on that field and cleared', async () => {
            const host = await render();
            type(host, 'change-current-password', 'wrong one');
            type(host, 'change-new-password', 'new secret!');
            await setState({
                changePassword: {
                    status: 'failed',
                    error: accountError('wrong-password', ACCOUNT_MESSAGES.wrongPassword),
                },
            });
            const changeSection = section(host, 'Change password');
            expect(changeSection.querySelector('[role="alert"]')?.textContent).toContain(
                ACCOUNT_MESSAGES.wrongPassword,
            );
            expect(input(host, 'change-current-password').value).toBe('');
            expect(input(host, 'change-new-password').value).toBe('new secret!');
        });
    });

    it('FR-016, FR-017: the delete section confirms with the password and asks the store to delete', async () => {
        const host = await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        button(host, 'Delete account').click();
        await fixture.whenStable();
        type(host, 'delete-password', 'secret');
        button(host, 'Delete the account and its synced data').click();
        expect(dispatch).toHaveBeenCalledWith(
            accountActions.deletionSubmitted({ confirmation: { confirmation: 'password', password: 'secret' } }),
        );
    });

    it('leaving the page resets its operations', async () => {
        await render();
        const dispatch = vi.spyOn(store, 'dispatch');
        fixture.destroy();
        for (const operation of ['signOut', 'signOutOthers', 'changePassword', 'deleteAccount'] as const) {
            expect(dispatch).toHaveBeenCalledWith(accountActions.operationReset({ operation }));
        }
    });
});
