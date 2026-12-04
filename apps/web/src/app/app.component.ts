import { Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { Store } from '@ngrx/store';

import { accountActions, AccountMenuComponent, selectAccountHeader } from './features/account';
import { SyncIndicatorComponent } from './features/sync';

/**
 * The shell: a sticky header with the sync state (sync FR-020, deferred: none of sync is in the initial
 * bundle) and the account menu (FR-009), and the routed page. No logic lives here.
 */
@Component({
    selector: 'app-root',
    imports: [RouterOutlet, RouterLink, AccountMenuComponent, SyncIndicatorComponent],
    templateUrl: './app.component.html',
    styleUrl: './app.component.scss',
})
export class AppComponent {
    private readonly store = inject(Store);

    protected readonly appName = 'NASA Image Search';
    protected readonly accountHeader = this.store.selectSignal(selectAccountHeader);

    protected signOut(): void {
        this.store.dispatch(accountActions.signOutRequested());
    }

    protected retryAccount(): void {
        this.store.dispatch(accountActions.sessionCheckRequested());
    }
}
