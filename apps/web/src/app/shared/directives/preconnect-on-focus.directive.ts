import { DestroyRef, Directive, DOCUMENT, inject, input, Renderer2 } from '@angular/core';

/**
 * Chrome drops a preconnect nobody used — after about 10 s for an HTTP/1.1
 * socket, under a minute for an HTTP/2 session — so the `<link
 * rel="preconnect">` in `index.html` is gone by the time a user who read the
 * page first starts typing. Older hints than this are replaced.
 */
export const PRECONNECT_REFRESH_MS = 9_000;

/**
 * Warms the connection to an API origin while the user is about to search:
 * on focus inside the host, and on a keystroke once the last hint is stale,
 * it (re)adds a CORS `<link rel="preconnect">`, so the TLS handshake runs
 * during the typing pause instead of after it.
 */
@Directive({
    selector: '[appPreconnectOnFocus]',
    host: { '(focusin)': 'warm()', '(input)': 'warm()' },
})
export class PreconnectOnFocusDirective {
    /** The origin to connect to, e.g. `https://images-api.nasa.gov`. */
    readonly appPreconnectOnFocus = input.required<string>();

    private readonly document = inject(DOCUMENT);
    private readonly renderer = inject(Renderer2);
    private link: HTMLLinkElement | null = null;
    private warmedAt = Number.NEGATIVE_INFINITY;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.removeLink());
    }

    protected warm(): void {
        const now = Date.now();
        if (this.link && now - this.warmedAt < PRECONNECT_REFRESH_MS) return;
        // A link already in the document is not processed again: only a new element makes the browser connect.
        this.removeLink();
        const link = this.document.createElement('link');
        this.renderer.setAttribute(link, 'rel', 'preconnect');
        this.renderer.setAttribute(link, 'href', this.appPreconnectOnFocus());
        // The API is fetched in CORS mode, so only a CORS-mode connection can be reused.
        this.renderer.setAttribute(link, 'crossorigin', '');
        this.renderer.appendChild(this.document.head, link);
        this.link = link;
        this.warmedAt = now;
    }

    private removeLink(): void {
        if (!this.link) return;
        this.renderer.removeChild(this.document.head, this.link);
        this.link = null;
    }
}
