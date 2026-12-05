import { DatePipe } from '@angular/common';
import { Component, computed, ElementRef, inject, linkedSignal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { filter } from 'rxjs';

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
 * reason. The panel closes as a disclosure popup does (QA 2026-12-05
 * re-test 3): on any navigation begun while it is open — its own "Sign in again" included — on
 * Escape wherever focus is, focus then back on the button, and on a click
 * outside the indicator.
 */
@Component({
    selector: 'app-sync-indicator',
    imports: [DatePipe, MatProgressSpinner, RouterLink],
    templateUrl: './sync-indicator.component.html',
    host: {
        '(document:keydown.escape)': 'closeFromKeyboard()',
        '(document:click)': 'closeIfOutside($event)',
    },
})
export class SyncIndicatorComponent {
    private readonly reloadPage = inject(PAGE_RELOAD);
    private readonly router = inject(Router);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
    /**
     * Navigations as they start: one under way when the panel opens — the app's first, whose lazy route can
     * end after the user has opened the panel — never closes it; one begun after does (QA 2026-12-05 race).
     */
    private readonly navigationStarted = toSignal(
        this.router.events.pipe(filter(event => event instanceof NavigationStart)),
    );
    protected readonly view = inject(Store).selectSignal(selectIndicatorView);
    /** Open until toggled, or until a navigation starts. */
    protected readonly isOpen = linkedSignal({ source: this.navigationStarted, computation: () => false });
    protected readonly panelId = 'sync-indicator-panel';
    /** "Sign in again" comes back to the page the user is on. */
    protected readonly returnUrl = computed(() => {
        this.view();
        return this.router.url;
    });

    protected toggle(): void {
        this.isOpen.update(isOpen => !isOpen);
    }

    protected closeFromKeyboard(): void {
        if (!this.isOpen()) return;
        this.isOpen.set(false);
        this.trigger()?.nativeElement.focus();
    }

    protected closeIfOutside(event: MouseEvent): void {
        if (!this.isOpen()) return;
        const target = event.target;
        if (target instanceof Node && this.host.nativeElement.contains(target)) return;
        this.isOpen.set(false);
    }

    protected reload(): void {
        this.reloadPage();
    }
}
