import { ComponentFixture, TestBed } from '@angular/core/testing';

import { accountError } from '../../data/account-errors';
import { ACCOUNT_MESSAGES } from '../../data/account-messages';
import { DeletionConfirmation } from '../../data/account.models';
import { Operation } from '../../state/account.reducer';

import { DeleteAccountFormComponent } from './delete-account-form.component';

describe('DeleteAccountFormComponent', () => {
    let fixture: ComponentFixture<DeleteAccountFormComponent>;
    let requested: DeletionConfirmation[];

    async function render(operation: Operation = { status: 'idle' }): Promise<HTMLElement> {
        fixture = TestBed.createComponent(DeleteAccountFormComponent);
        fixture.componentRef.setInput('email', 'ann@example.com');
        fixture.componentRef.setInput('operation', operation);
        requested = [];
        fixture.componentInstance.confirmed.subscribe(confirmation => requested.push(confirmation));
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    async function setOperation(operation: Operation): Promise<void> {
        fixture.componentRef.setInput('operation', operation);
        await fixture.whenStable();
    }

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
    const open = async (host: HTMLElement): Promise<void> => {
        button(host, 'Delete account').click();
        await fixture.whenStable();
    };

    it('owner question 5: collapsed until "Delete account" expands it', async () => {
        const host = await render();
        expect(button(host, 'Delete account').getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelector('#delete-password')).toBeNull();
        await open(host);
        expect(button(host, 'Delete account').getAttribute('aria-expanded')).toBe('true');
        expect(input(host, 'delete-password').getAttribute('autocomplete')).toBe('current-password');
    });

    it('FR-016: the delete button names what is erased; the password confirms it', async () => {
        const host = await render();
        await open(host);
        type(host, 'delete-password', 'secret');
        button(host, 'Delete the account and its synced data').click();
        expect(requested).toEqual([{ confirmation: 'password', password: 'secret' }]);
    });

    it('FR-016: an empty password is named and nothing is sent', async () => {
        const host = await render();
        await open(host);
        button(host, 'Delete the account and its synced data').click();
        await fixture.whenStable();
        expect(host.querySelector('mat-error')?.textContent).toContain(ACCOUNT_MESSAGES.passwordRequired);
        expect(requested).toEqual([]);
    });

    it('FR-017: "Forgot your password?" switches to typing the shown email', async () => {
        const host = await render();
        await open(host);
        button(host, 'Forgot your password?').click();
        await fixture.whenStable();
        expect(host.querySelector('#delete-password')).toBeNull();
        expect(host.textContent).toContain('ann@example.com');
        type(host, 'delete-email', 'Ann@Example.com');
        button(host, 'Delete the account and its synced data').click();
        expect(requested).toEqual([{ confirmation: 'email', email: 'Ann@Example.com' }]);
        button(host, 'Use the password instead').click();
        await fixture.whenStable();
        expect(host.querySelector('#delete-password')).not.toBeNull();
    });

    it('FR-017: a mismatched email is said on the email field', async () => {
        const host = await render();
        await open(host);
        button(host, 'Forgot your password?').click();
        await fixture.whenStable();
        await setOperation({ status: 'failed', error: accountError('email-mismatch', ACCOUNT_MESSAGES.emailMismatch) });
        expect(host.querySelector('mat-error')?.textContent).toContain(ACCOUNT_MESSAGES.emailMismatch);
    });

    it('FR-017: a wrong password is said on the password field and cleared', async () => {
        const host = await render();
        await open(host);
        type(host, 'delete-password', 'wrong');
        button(host, 'Delete the account and its synced data').click();
        await setOperation({ status: 'pending' });
        await setOperation({ status: 'failed', error: accountError('wrong-password', ACCOUNT_MESSAGES.wrongPassword) });
        expect(host.querySelector('mat-error')?.textContent).toContain(ACCOUNT_MESSAGES.wrongPassword);
        expect(input(host, 'delete-password').value).toBe('');
    });

    it('FR-022: another failure is an alert in the section; pending is busy', async () => {
        const host = await render();
        await open(host);
        await setOperation({ status: 'failed', error: accountError('unavailable', ACCOUNT_MESSAGES.unavailable) });
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(ACCOUNT_MESSAGES.unavailable);
        await setOperation({ status: 'pending' });
        expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
        expect(button(host, 'Deleting the account').disabled).toBe(true);
    });
});
