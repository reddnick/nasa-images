import { afterNextRender, Component, ElementRef, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * FR-028 (changed 2026-12-06): an address that is not one of the app's pages says so and offers the way
 * on — the search page — while the address stays as typed. Never prebuilt (platform/prerender FR-004):
 * the host answers an unknown address with the client index and the app draws this page.
 */
@Component({
    selector: 'app-not-found-page',
    imports: [RouterLink],
    templateUrl: './not-found.page.html',
})
export class NotFoundPage {
    private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

    constructor() {
        // The heading takes focus, as on the other text pages, so a screen reader starts here and the
        // next Tab reaches the link. It never scrolls.
        afterNextRender(() => this.heading().nativeElement.focus({ preventScroll: true }));
    }
}
