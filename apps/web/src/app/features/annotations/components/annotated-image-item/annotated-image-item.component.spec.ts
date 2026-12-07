import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AnnotatedImageItem } from '../../data/annotated-images.models';

import { AnnotatedImageItemComponent } from './annotated-image-item.component';

const ITEM: AnnotatedImageItem = {
    id: 'PIA12235',
    title: 'Nearside of the Moon',
    polygonCount: 3,
    changedAt: 1,
    thumbnailUrl: 'https://images-assets.nasa.gov/image/PIA12235/PIA12235~thumb.jpg',
    savedThumbnail: null,
    needsConnection: false,
};

describe('AnnotatedImageItemComponent', () => {
    let fixture: ComponentFixture<AnnotatedImageItemComponent>;
    let host: HTMLElement;

    async function render(
        item: AnnotatedImageItem,
        options: { active?: boolean; offline?: boolean } = {},
    ): Promise<void> {
        fixture = TestBed.createComponent(AnnotatedImageItemComponent);
        fixture.componentRef.setInput('title', item.title);
        fixture.componentRef.setInput('polygonCount', item.polygonCount);
        fixture.componentRef.setInput('thumbnailUrl', item.thumbnailUrl);
        fixture.componentRef.setInput('needsConnection', item.needsConnection);
        fixture.componentRef.setInput('savedSrc', item.savedThumbnail);
        fixture.componentRef.setInput('optionId', `annotated-image-${item.id}`);
        fixture.componentRef.setInput('active', options.active ?? false);
        fixture.componentRef.setInput('offline', options.offline ?? false);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [AnnotatedImageItemComponent] }).compileComponents();
    });

    it('FR-007, FR-021: an option with the title and "N polygons", both in its accessible name', async () => {
        await render(ITEM);
        expect(host.getAttribute('role')).toBe('option');
        expect(host.id).toBe('annotated-image-PIA12235');
        expect(host.textContent).toContain('Nearside of the Moon');
        expect(host.textContent).toContain('3 polygons');
        expect(host.getAttribute('aria-label')).toBe('Nearside of the Moon, 3 polygons');
    });

    it('FR-007: one polygon is "1 polygon"', async () => {
        await render({ ...ITEM, polygonCount: 1 });
        expect(host.textContent).toContain('1 polygon');
        expect(host.textContent).not.toContain('1 polygons');
    });

    it('FR-008: a long title is cut to fit, the full title stays in the accessible name', async () => {
        const title = 'A very long title '.repeat(20).trim();
        await render({ ...ITEM, title });
        const shown = host.querySelector('[data-testid="title"]');
        expect(shown?.classList).toContain('truncate');
        expect(host.getAttribute('aria-label')).toContain(title);
    });

    it("FR-007: the library's thumbnail loads lazily in a reserved box and is decorative", async () => {
        await render(ITEM);
        const img = host.querySelector('img');
        expect(img?.getAttribute('src')).toBe(ITEM.thumbnailUrl);
        expect(img?.getAttribute('loading')).toBe('lazy');
        expect(img?.getAttribute('alt')).toBe('');
        expect(host.querySelector('[data-testid="thumbnail-box"]')).not.toBeNull();
    });

    it('FR-007: without a thumbnail, or when it fails, a placeholder of the same box', async () => {
        await render({ ...ITEM, thumbnailUrl: null });
        expect(host.querySelector('img')).toBeNull();
        expect(host.querySelector('[data-testid="thumbnail-placeholder"]')).not.toBeNull();

        await render(ITEM);
        host.querySelector('img')?.dispatchEvent(new Event('error'));
        await fixture.whenStable();
        expect(host.querySelector('img')).toBeNull();
        expect(host.querySelector('[data-testid="thumbnail-placeholder"]')).not.toBeNull();
    });

    it('FR-019, PWA FR-012: offline the thumbnail is the placeholder that says it needs a connection', async () => {
        await render(ITEM, { offline: true });
        expect(host.querySelector('img')).toBeNull();
        expect(host.querySelector('[data-testid="thumbnail-placeholder"]')?.getAttribute('title')).toBe(
            'Needs a connection',
        );
    });

    it('QA 2026-12-07 BUG 1: offline, a thumbnail saved on the device is shown from it, not the placeholder', async () => {
        await render({ ...ITEM, savedThumbnail: 'blob:saved-thumb' }, { offline: true });
        expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:saved-thumb');
        expect(host.querySelector('[data-testid="thumbnail-placeholder"]')).toBeNull();
    });

    it('FR-019, FR-021: an image not saved offline is marked "Needs a connection", in its accessible name too', async () => {
        await render({ ...ITEM, needsConnection: true }, { offline: true });
        expect(host.textContent).toContain('Needs a connection');
        expect(host.getAttribute('aria-label')).toBe('Nearside of the Moon, 3 polygons, needs a connection');
    });

    it('SC-003, review HIGH 1: values in, so an equal item from a new list changes nothing on screen', async () => {
        await render(ITEM);
        const img = host.querySelector('img');
        fixture.componentRef.setInput('title', 'Nearside of the Moon');
        fixture.componentRef.setInput('thumbnailUrl', ITEM.thumbnailUrl);
        await fixture.whenStable();
        expect(host.querySelector('img')).toBe(img);
    });

    it('FR-007: an item recycled for another image forgets a failed thumbnail', async () => {
        await render(ITEM);
        host.querySelector('img')?.dispatchEvent(new Event('error'));
        await fixture.whenStable();
        fixture.componentRef.setInput('thumbnailUrl', 'https://images-assets.nasa.gov/image/PIA2/PIA2~thumb.jpg');
        await fixture.whenStable();
        expect(host.querySelector('img')?.getAttribute('src')).toContain('PIA2');
    });

    it('FR-020: the active item is the selected option', async () => {
        await render(ITEM, { active: true });
        expect(host.getAttribute('aria-selected')).toBe('true');
        await render(ITEM);
        expect(host.getAttribute('aria-selected')).toBe('false');
    });
});
