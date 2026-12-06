import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink, RouterOutlet } from '@angular/router';
import { Store } from '@ngrx/store';

import { APP_VERSION } from './core/config/app-version.token';
import { NETWORK_ONLINE } from './core/lifecycle/online.token';
import { accountActions, AccountMenuComponent, selectAccountHeader } from './features/account';
import { AppVersionComponent, OfflineStatusComponent, UpdateBarComponent } from './features/platform';
import { SyncIndicatorComponent } from './features/sync';

/**
 * The shell: a sticky header with the sync state (sync FR-020, deferred: none of sync is in the initial
 * bundle) and the account menu (FR-009), and the routed page. platform/pwa: the offline indicator
 * (FR-019), the update notice (FR-014) and the version line (FR-018), each deferred the same way. No logic
 * lives here.
 */
@Component({
    selector: 'app-root',
    imports: [
        RouterOutlet,
        RouterLink,
        AccountMenuComponent,
        SyncIndicatorComponent,
        OfflineStatusComponent,
        UpdateBarComponent,
        AppVersionComponent,
    ],
    templateUrl: './app.component.html',
    styleUrl: './app.component.scss',
})
export class AppComponent {
    private readonly store = inject(Store);

    protected readonly appName = 'NASA Image Search';
    protected readonly accountHeader = this.store.selectSignal(selectAccountHeader);
    /** platform/pwa FR-024 (changed 2026-12-06): offline, an unavailable session can still be signed out. */
    private readonly online = toSignal(inject(NETWORK_ONLINE), { requireSync: true });
    protected readonly offline = computed(() => !this.online());
    /** platform/pwa FR-018: which build runs, in the footer. */
    protected readonly build = inject(APP_VERSION);

    protected signOut(): void {
        this.store.dispatch(accountActions.signOutRequested());
    }

    protected retryAccount(): void {
        this.store.dispatch(accountActions.sessionCheckRequested());
    }
}
