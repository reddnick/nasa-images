import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { NotFoundPage } from './not-found.page';

describe('NotFoundPage (typeahead FR-028)', () => {
    async function render(): Promise<HTMLElement> {
        TestBed.configureTestingModule({ providers: [provideRouter([])] });
        const fixture = TestBed.createComponent(NotFoundPage);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    afterEach(() => vi.restoreAllMocks());

    it('FR-028: says the page was not found and why', async () => {
        const host = await render();
        expect(host.querySelector('h1')?.textContent?.trim()).toBe('Page not found');
        expect(host.textContent).toContain('There is no page at this address in NASA Image Search.');
    });

    it('FR-028: links to the search page', async () => {
        const link = (await render()).querySelector('a');
        expect(link?.textContent?.trim()).toBe('Go to search');
        expect(link?.getAttribute('href')).toBe('/search');
    });

    it('FR-028: the heading takes focus without scrolling, so the next Tab reaches the link', async () => {
        const focus = vi.spyOn(HTMLElement.prototype, 'focus');
        const host = await render();
        expect(document.activeElement).toBe(host.querySelector('h1'));
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });
});
