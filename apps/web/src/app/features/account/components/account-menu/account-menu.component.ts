import { Component, computed, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';

import { AccountHeader } from '../../state/account.selectors';

/**
 * The account in the header (FR-009; owner question 2, answered 2026-12-04:
 * one menu button). It says the state in words — "Not signed in" or the
 * email — and its accessible name says it in full, even when the email is
 * truncated at 360 px.
 */
@Component({
    selector: 'app-account-menu',
    imports: [MatButton, MatMenu, MatMenuItem, MatMenuTrigger, MatProgressSpinner, RouterLink],
    templateUrl: './account-menu.component.html',
})
export class AccountMenuComponent {
    readonly header = input.required<AccountHeader>();
    readonly signOut = output<void>();
    readonly retry = output<void>();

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
