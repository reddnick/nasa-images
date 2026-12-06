import { Component, computed, input, output, signal } from '@angular/core';

import { AccountHeader } from '../../state/account.selectors';

import { AccountMenuPanelComponent } from './account-menu-panel.component';

/**
 * The account in the header (FR-009; owner question 2, answered 2026-12-04:
 * one menu button). It says the state in words — "Not signed in" or the
 * email — and its accessible name says it in full, even when the email is
 * truncated at 360 px. The menu panel itself is lazy (`AccountMenuPanelComponent`).
 */
@Component({
    selector: 'app-account-menu',
    imports: [AccountMenuPanelComponent],
    templateUrl: './account-menu.component.html',
})
export class AccountMenuComponent {
    readonly header = input.required<AccountHeader>();
    /**
     * PWA FR-024 (changed 2026-12-06): the device reports itself offline — an unavailable session may then
     * be signed out on the device (owner: "Sign out only when offline").
     */
    readonly offline = input(false);
    readonly signOut = output<void>();
    readonly retry = output<void>();

    /** The button was used once: the menu panel loads and stays. */
    protected readonly isRequested = signal(false);

    protected readonly label = computed((): string => {
        const header = this.header();
        switch (header.status) {
            case 'checking':
                return 'Account: checking sign-in';
            case 'signed-out':
                return 'Account: not signed in';
            case 'signed-in':
                return `Account: signed in as ${header.email}`;
            case 'unavailable':
                return 'Account: unavailable';
        }
    });

    protected readonly text = computed((): string => {
        const header = this.header();
        switch (header.status) {
            case 'checking':
                return 'Checking sign-in';
            case 'signed-out':
                return 'Not signed in';
            case 'signed-in':
                return header.email;
            case 'unavailable':
                return 'Account unavailable';
        }
    });
}
