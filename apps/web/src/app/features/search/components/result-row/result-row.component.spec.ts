import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SearchResult } from '../../data/search.models';

import { ResultRowComponent } from './result-row.component';

const RESULT: SearchResult = {
    id: 'PIA12235',
    title: 'Nearside of the Moon',
    dateCreated: '2009-09-24T18:00:22Z',
    center: 'JPL',
    thumbnailUrl: 'https://images-assets.nasa.gov/image/PIA12235/PIA12235~thumb.jpg',
    image: null,
};

describe('ResultRowComponent', () => {
    let fixture: ComponentFixture<ResultRowComponent>;
    let host: HTMLElement;

    async function render(result: SearchResult, active = false): Promise<void> {
        fixture = TestBed.createComponent(ResultRowComponent);
        fixture.componentRef.setInput('result', result);
        fixture.componentRef.setInput('rowId', `row-${result.id}`);
        fixture.componentRef.setInput('active', active);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [ResultRowComponent] }).compileComponents();
    });

    it('FR-022: shows the title, the date and the centre', async () => {
        await render(RESULT);
        expect(host.textContent).toContain('Nearside of the Moon');
        expect(host.textContent).toContain('2009');
        expect(host.textContent).toContain('JPL');
    });

    it('FR-022: a missing centre leaves no empty label behind', async () => {
        await render({ ...RESULT, center: null });
        expect(host.querySelector('[data-testid="center"]')).toBeNull();
    });

    it('FR-016: the thumbnail loads lazily from the preview URL and is decorative', async () => {
        await render(RESULT);
        const img = host.querySelector('img');
        expect(img?.getAttribute('src')).toBe(RESULT.thumbnailUrl);
        expect(img?.getAttribute('loading')).toBe('lazy');
        expect(img?.getAttribute('alt')).toBe('');
    });

    it('FR-016: without a preview a placeholder of the same box is shown instead of an image', async () => {
        await render({ ...RESULT, thumbnailUrl: null });
        expect(host.querySelector('img')).toBeNull();
        expect(host.querySelector('[data-testid="thumbnail-placeholder"]')).not.toBeNull();
    });

    it('FR-016: a thumbnail that fails to load is replaced by the placeholder', async () => {
        await render(RESULT);
        host.querySelector('img')?.dispatchEvent(new Event('error'));
        await fixture.whenStable();
        expect(host.querySelector('img')).toBeNull();
        expect(host.querySelector('[data-testid="thumbnail-placeholder"]')).not.toBeNull();
    });

    it('FR-024: the row is a listbox option with the id the list points at', async () => {
        await render(RESULT);
        expect(host.getAttribute('role')).toBe('option');
        expect(host.id).toBe('row-PIA12235');
        expect(host.getAttribute('aria-selected')).toBe('false');
    });

    it('FR-024: the active row says so', async () => {
        await render(RESULT, true);
        expect(host.getAttribute('aria-selected')).toBe('true');
    });

    it('FR-012: the row has the fixed height the virtual list relies on', async () => {
        await render(RESULT);
        expect(host.className).toContain('h-[var(--row-height)]');
    });

    describe('PWA: saved and offline thumbnails', () => {
        it('FR-011: a saved thumbnail is shown from its object URL, decorative and without the image loader', async () => {
            fixture = TestBed.createComponent(ResultRowComponent);
            fixture.componentRef.setInput('result', RESULT);
            fixture.componentRef.setInput('rowId', 'row');
            fixture.componentRef.setInput('savedSrc', 'blob:saved-1');
            fixture.componentRef.setInput('offline', true);
            await fixture.whenStable();
            host = fixture.nativeElement as HTMLElement;
            const img = host.querySelector('img');
            expect(img?.getAttribute('src')).toBe('blob:saved-1');
            expect(img?.getAttribute('alt')).toBe('');
        });

        it('FR-012: offline, a thumbnail that is not saved shows the placeholder saying it needs a connection', async () => {
            fixture = TestBed.createComponent(ResultRowComponent);
            fixture.componentRef.setInput('result', RESULT);
            fixture.componentRef.setInput('rowId', 'row');
            fixture.componentRef.setInput('offline', true);
            await fixture.whenStable();
            host = fixture.nativeElement as HTMLElement;
            expect(host.querySelector('img')).toBeNull();
            const placeholder = host.querySelector('[data-testid="thumbnail-placeholder"]');
            expect(placeholder?.getAttribute('role')).toBe('img');
            expect(placeholder?.getAttribute('aria-label')).toBe('Needs a connection');
        });

        it('FR-011: a thumbnail loaded from the network reports that it was shown, with its URL', async () => {
            await render(RESULT);
            const shown: string[] = [];
            fixture.componentInstance.shown.subscribe(url => shown.push(url));
            host.querySelector('img')?.dispatchEvent(new Event('load'));
            expect(shown).toEqual([RESULT.thumbnailUrl]);
        });

        it('FR-011: a row whose thumbnail never loads reports nothing', async () => {
            await render(RESULT);
            const shown: string[] = [];
            fixture.componentInstance.shown.subscribe(url => shown.push(url));
            host.querySelector('img')?.dispatchEvent(new Event('error'));
            expect(shown).toEqual([]);
        });
    });
});
