import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';

import { PAGE_RELOAD } from '../../../../core/lifecycle/page-reload.token';
import { selectIndicatorView } from '../../state/sync.selectors';

/**
 * The sync state in the header (FR-020, SC-008, plan «UI states»): a button
 * with the state in words — a spinner while sending, nothing while sync is
 * off — that opens a small panel with the explanation, the time of the last
 * success and what the user can do (sign in again, reload). Text only, no
 * colour-only state; the label is announced politely when it changes.
 * Loaded by the shell inside `@defer (when …)` once the session is known
 * (T424: `on idle` cost the initial bundle its trigger runtime), so none of
 * sync reaches the initial bundle; it reads the store itself for the same
 * reason.
 */
@Component({
    selector: 'app-sync-indicator',
    imports: [DatePipe, MatProgressSpinner, RouterLink],
    templateUrl: './sync-indicator.component.html',
    host: { '(keydown.escape)': 'isOpen.set(false)' },
})
export class SyncIndicatorComponent {
    private readonly reloadPage = inject(PAGE_RELOAD);
    private readonly router = inject(Router);
    protected readonly view = inject(Store).selectSignal(selectIndicatorView);
    protected readonly isOpen = signal(false);
    protected readonly panelId = 'sync-indicator-panel';
    /** "Sign in again" comes back to the page the user is on. */
    protected readonly returnUrl = computed(() => {
        this.view();
        return this.router.url;
    });

    protected toggle(): void {
        this.isOpen.update(isOpen => !isOpen);
    }

    protected reload(): void {
        this.reloadPage();
    }
}
