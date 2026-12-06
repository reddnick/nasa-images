import { DOCUMENT } from '@angular/common';
import { afterNextRender, Component, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';
import { Store } from '@ngrx/store';

import { platformActions } from '../../state/platform.actions';
import { selectUpdateNotice } from '../../state/platform.selectors';
import { UpdateNoticeComponent } from '../update-notice/update-notice.component';

/**
 * FR-014: the update notice as the shell places it — inside `@defer`, reading the store itself, so none of the
 * platform domain reaches the initial bundle. The bar floats at the bottom of the window, over the page, so its
 * arrival moves nothing (QA 2026-12-06 re-test BUG 2). An invisible copy of it stays in the page's flow, at the
 * very end, so the page can always scroll clear of the bar and nothing it shows — the footer's version
 * (FR-018) — stays hidden under it (QA 2026-12-06 re-test 2). The copy is the same notice, so it wraps the same
 * at every width; it adds room below the footer only, which shifts nothing on screen. While the bar is up the
 * page also keeps a scroll padding of the bar's height, so what is scrolled into view — by focus, by a link —
 * never lands under it.
 */
@Component({
    selector: 'app-update-bar',
    imports: [UpdateNoticeComponent],
    template: `
        <div class="invisible" aria-hidden="true" inert data-testid="update-bar-room">
            <app-update-notice [notice]="notice()" />
        </div>
        <div #bar class="fixed inset-x-0 bottom-0 z-(--z-sticky)">
            <app-update-notice [notice]="notice()" (reload)="onReload()" (dismiss)="onDismiss()" />
        </div>
    `,
})
export class UpdateBarComponent {
    private readonly store = inject(Store);
    protected readonly notice = this.store.selectSignal(selectUpdateNotice);
    private readonly bar = viewChild.required<ElementRef<HTMLElement>>('bar');

    constructor() {
        const root = inject(DOCUMENT).documentElement;
        const destroyRef = inject(DestroyRef);
        const setPadding = (height: number): void => {
            root.style.scrollPaddingBottom = height > 0 ? `${Math.ceil(height)}px` : '';
        };
        afterNextRender(() => {
            if (typeof ResizeObserver === 'undefined') return;
            const observer = new ResizeObserver(entries => setPadding(entries.at(-1)?.contentRect.height ?? 0));
            observer.observe(this.bar().nativeElement);
            destroyRef.onDestroy(() => {
                observer.disconnect();
                setPadding(0);
            });
        });
    }

    protected onReload(): void {
        this.store.dispatch(platformActions.reloadClicked());
    }

    protected onDismiss(): void {
        this.store.dispatch(platformActions.noticeDismissed());
    }
}
