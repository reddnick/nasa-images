import { CdkVirtualScrollViewport } from '@angular/cdk/scrolling';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { SearchResult } from '../../data/search.models';
import { Tail } from '../../state/search.reducer';

import { ResultListComponent, shouldLoadMore } from './result-list.component';

const results = (count: number): SearchResult[] =>
    Array.from({ length: count }, (_, i) => ({
        id: `id-${i}`,
        title: `Title ${i}`,
        dateCreated: '2020-01-01T00:00:00Z',
        center: null,
        thumbnailUrl: null,
        image: null,
    }));

describe('ResultListComponent', () => {
    let fixture: ComponentFixture<ResultListComponent>;
    let host: HTMLElement;
    let listbox: HTMLElement;

    async function render(items: SearchResult[], tail: Tail = { kind: 'idle' }): Promise<void> {
        fixture = TestBed.createComponent(ResultListComponent);
        fixture.componentRef.setInput('results', items);
        fixture.componentRef.setInput('counts', { loaded: items.length, total: 20_299 });
        fixture.componentRef.setInput('tail', tail);
        fixture.componentRef.setInput('prefetchRows', 40);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
        const box = host.querySelector<HTMLElement>('[role="listbox"]');
        if (!box) throw new Error('no listbox rendered');
        listbox = box;
    }

    const key = (name: string): KeyboardEvent => {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
        listbox.dispatchEvent(event);
        return event;
    };

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [ResultListComponent] }).compileComponents();
    });

    it('FR-013: renders only a window of the loaded rows, never all of them', async () => {
        await render(results(500));
        await fixture.whenStable();
        const rendered = host.querySelectorAll('[role="option"]').length;
        expect(rendered).toBeGreaterThan(0);
        expect(rendered).toBeLessThan(500);
    });

    it('FR-013: a row keeps its layout position while it lives, so recycling reports no layout shift', async () => {
        await render(results(500));
        const viewport = fixture.debugElement
            .query(By.directive(CdkVirtualScrollViewport))
            .injector.get(CdkVirtualScrollViewport);
        const row = (id: string): HTMLElement | null => host.querySelector<HTMLElement>(`#result-${id}`);
        const rows = (): HTMLElement | null => row('id-0')?.parentElement ?? row('id-40')?.parentElement ?? null;
        expect(row('id-0')?.style.top).toBe('0px');
        expect(rows()?.style.transform).toBe('translateY(0px)');

        viewport.setRenderedRange({ start: 40, end: 52 });
        await fixture.whenStable();
        // Under a loaded full run the viewport may recompute its range from its scroll offset before this
        // reads it (jsdom has no layout to scroll), so check the rows against the range it settled on; the
        // position maths for any range is covered by virtual-rows.directive.spec.ts.
        const { start, end } = viewport.getRenderedRange();
        // The row sits at its absolute index in layout; the container's transform cancels the CDK's offset.
        expect(row(`id-${start}`)?.style.top).toBe(`${start * 88}px`);
        expect(rows()?.style.transform).toBe(`translateY(${-start * 88}px)`);
        expect(rows()?.style.height).toBe(`${(end - start) * 88}px`);
    });

    it('FR-024: the list is a focusable, labelled listbox', async () => {
        await render(results(5));
        expect(listbox.getAttribute('tabindex')).toBe('0');
        expect(listbox.getAttribute('aria-label')).toMatch(/results/i);
    });

    it('FR-023: clicking a row activates that result', async () => {
        await render(results(5));
        const activated = vi.fn();
        fixture.componentInstance.activate.subscribe(activated);
        host.querySelector<HTMLElement>('#result-id-2')?.click();
        expect(activated).toHaveBeenCalledWith('id-2');
    });

    it('FR-023, polygon editor FR-004 (QA): a clicked row becomes the active one, so focus comes back to it', async () => {
        await render(results(5));
        host.querySelector<HTMLElement>('#result-id-2')?.click();
        await fixture.whenStable();
        expect(host.querySelector('[role="listbox"]')?.getAttribute('aria-activedescendant')).toBe('result-id-2');
    });

    it('FR-024: Arrow keys move the active row and the listbox points at it', async () => {
        await render(results(5));
        fixture.componentInstance.focus();
        expect(document.activeElement).toBe(listbox);

        key('ArrowDown');
        await fixture.whenStable();
        expect(listbox.getAttribute('aria-activedescendant')).toBe('result-id-0');
        expect(host.querySelector('#result-id-0')?.getAttribute('aria-selected')).toBe('true');

        key('ArrowDown');
        key('ArrowDown');
        await fixture.whenStable();
        expect(listbox.getAttribute('aria-activedescendant')).toBe('result-id-2');

        key('ArrowUp');
        await fixture.whenStable();
        expect(listbox.getAttribute('aria-activedescendant')).toBe('result-id-1');
        expect(host.querySelector('#result-id-2')?.getAttribute('aria-selected')).toBe('false');
    });

    it('FR-024: Home and End jump to the first and last row, Arrow Up stops at the top', async () => {
        await render(results(50));
        key('End');
        await fixture.whenStable();
        expect(listbox.getAttribute('aria-activedescendant')).toBe('result-id-49');
        key('Home');
        key('ArrowUp');
        await fixture.whenStable();
        expect(listbox.getAttribute('aria-activedescendant')).toBe('result-id-0');
    });

    it('FR-024: Enter and Space activate the active row, and the keys do not scroll the page', async () => {
        await render(results(5));
        const activated = vi.fn();
        fixture.componentInstance.activate.subscribe(activated);
        key('ArrowDown');
        key('ArrowDown');
        const enter = key('Enter');
        expect(activated).toHaveBeenLastCalledWith('id-1');
        expect(enter.defaultPrevented).toBe(true);
        const space = key(' ');
        expect(activated).toHaveBeenCalledTimes(2);
        expect(space.defaultPrevented).toBe(true);
    });

    it('FR-024: Enter with no active row does nothing; Escape hands focus back', async () => {
        await render(results(5));
        const activated = vi.fn();
        const escaped = vi.fn();
        fixture.componentInstance.activate.subscribe(activated);
        fixture.componentInstance.escape.subscribe(escaped);
        key('Enter');
        expect(activated).not.toHaveBeenCalled();
        key('Escape');
        expect(escaped).toHaveBeenCalledTimes(1);
    });

    it('FR-009: fewer rows than the prefetch distance asks for more right away, once', async () => {
        fixture = TestBed.createComponent(ResultListComponent);
        const asked = vi.fn();
        fixture.componentInstance.loadMore.subscribe(asked);
        fixture.componentRef.setInput('results', results(3));
        fixture.componentRef.setInput('counts', { loaded: 3, total: 20_299 });
        fixture.componentRef.setInput('tail', { kind: 'idle' });
        fixture.componentRef.setInput('prefetchRows', 40);
        await fixture.whenStable();
        fixture.changeDetectorRef.markForCheck();
        await fixture.whenStable();
        expect(asked).toHaveBeenCalledTimes(1);
    });

    it('QA 2026-12-06 BUG 7: once a batch that needed the connection may load again, the list asks for it again', async () => {
        fixture = TestBed.createComponent(ResultListComponent);
        const asked = vi.fn();
        fixture.componentInstance.loadMore.subscribe(asked);
        fixture.componentRef.setInput('results', results(3));
        fixture.componentRef.setInput('counts', { loaded: 3, total: 20_299 });
        fixture.componentRef.setInput('tail', { kind: 'idle' });
        fixture.componentRef.setInput('prefetchRows', 40);
        await fixture.whenStable();
        expect(asked).toHaveBeenCalledTimes(1);

        fixture.componentRef.setInput('tail', { kind: 'needs-connection' });
        await fixture.whenStable();
        fixture.componentRef.setInput('tail', { kind: 'idle' });
        await fixture.whenStable();
        expect(asked).toHaveBeenCalledTimes(2);
    });

    it('FR-009: no request when the tail is not idle', async () => {
        fixture = TestBed.createComponent(ResultListComponent);
        const asked = vi.fn();
        fixture.componentInstance.loadMore.subscribe(asked);
        fixture.componentRef.setInput('results', results(3));
        fixture.componentRef.setInput('counts', { loaded: 3, total: 3 });
        fixture.componentRef.setInput('tail', { kind: 'end' });
        fixture.componentRef.setInput('prefetchRows', 40);
        await fixture.whenStable();
        expect(asked).not.toHaveBeenCalled();
    });

    it('FR-024: entering from the field focuses the list and activates the first row at once', async () => {
        await render(results(5));
        fixture.componentInstance.enterFromField();
        await fixture.whenStable();
        expect(document.activeElement).toBe(listbox);
        expect(listbox.getAttribute('aria-activedescendant')).toBe('result-id-0');
        key('ArrowDown');
        await fixture.whenStable();
        expect(listbox.getAttribute('aria-activedescendant')).toBe('result-id-1');
    });

    it('FR-024: entering again keeps the row the user was on', async () => {
        await render(results(5));
        fixture.componentInstance.enterFromField();
        key('ArrowDown');
        key('ArrowDown');
        fixture.componentInstance.enterFromField();
        await fixture.whenStable();
        expect(listbox.getAttribute('aria-activedescendant')).toBe('result-id-2');
    });

    it('FR-009: the threshold counts from the last visible row, not from the rendered buffer', () => {
        expect(shouldLoadMore(39, 50, 10)).toBe(true); // 10 rows remain below the visible one
        expect(shouldLoadMore(38, 50, 10)).toBe(false); // 11 remain — too early
        expect(shouldLoadMore(49, 50, 10)).toBe(true);
        expect(shouldLoadMore(0, 0, 10)).toBe(false);
    });

    it('FR-009: at the default distance of 40, eight visible rows of a first batch do not ask yet', () => {
        const { prefetchRows } = TestBed.createComponent(ResultListComponent).componentInstance;
        expect(prefetchRows()).toBe(40);
        expect(shouldLoadMore(7, 50, prefetchRows())).toBe(false); // a phone shows about eight rows
        expect(shouldLoadMore(9, 50, prefetchRows())).toBe(true); // 40 rows remain below the tenth
        // SC-005: once the next batch lands, the same position is a full batch away from the end again.
        expect(shouldLoadMore(49, 100, prefetchRows())).toBe(false);
    });

    it('FR-019: a retry from the tail is forwarded', async () => {
        await render(results(3), {
            kind: 'error',
            error: { code: 'network.offline', message: 'Offline', retryable: true },
        });
        const retried = vi.fn();
        fixture.componentInstance.retryTail.subscribe(retried);
        host.querySelector('button')?.click();
        expect(retried).toHaveBeenCalledTimes(1);
    });

    it('PWA FR-011, FR-012: rows get their saved thumbnail by asset URL, and the offline placeholder without one', async () => {
        const items = results(2).map((item, index) => ({ ...item, thumbnailUrl: `https://t/${index}` }));
        fixture = TestBed.createComponent(ResultListComponent);
        fixture.componentRef.setInput('results', items);
        fixture.componentRef.setInput('counts', { loaded: 2, total: 2 });
        fixture.componentRef.setInput('tail', { kind: 'end' });
        fixture.componentRef.setInput('savedThumbnails', { 'https://t/0': 'blob:zero' });
        fixture.componentRef.setInput('offline', true);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;

        const rows = host.querySelectorAll('[role="option"]');
        expect(rows[0]?.querySelector('img')?.getAttribute('src')).toBe('blob:zero');
        expect(rows[1]?.querySelector('[aria-label="Needs a connection"]')).not.toBeNull();
    });

    it('PWA FR-011: a row whose thumbnail was shown is passed on with its URL', async () => {
        const items = results(1).map(item => ({ ...item, thumbnailUrl: 'https://t/0' }));
        await render(items);
        const shown: string[] = [];
        fixture.componentInstance.thumbnailShown.subscribe(url => shown.push(url));
        host.querySelector('[role="option"] img')?.dispatchEvent(new Event('load'));
        expect(shown).toEqual(['https://t/0']);
    });
});
