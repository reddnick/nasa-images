import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { selectUpdateNotice } from '../../state/platform.selectors';

import { UpdateBarComponent } from './update-bar.component';

describe('UpdateBarComponent', () => {
    let store: MockStore;

    beforeEach(() => {
        TestBed.configureTestingModule({ imports: [UpdateBarComponent], providers: [provideMockStore()] });
        store = TestBed.inject(MockStore);
    });

    afterEach(() => store.resetSelectors());

    it('QA 2026-12-06 re-test 2 (FR-018): while the notice is up, an invisible copy keeps its room at the end of the page; the bar itself floats', async () => {
        store.overrideSelector(selectUpdateNotice, { kind: 'available' });
        const fixture = TestBed.createComponent(UpdateBarComponent);
        await fixture.whenStable();
        const host = fixture.nativeElement as HTMLElement;

        const room = host.querySelector('[data-testid="update-bar-room"]');
        expect(room?.classList.contains('invisible')).toBe(true);
        expect(room?.getAttribute('aria-hidden')).toBe('true');
        expect(room?.hasAttribute('inert')).toBe(true);
        expect(room?.textContent).toContain('New version available.');

        const bar = host.querySelector('.fixed');
        expect(bar?.textContent).toContain('New version available.');
        expect(host.querySelectorAll('[role="status"]')).toHaveLength(2);
    });

    it('QA 2026-12-06 re-test 2: without a notice there is no bar and no room', async () => {
        store.overrideSelector(selectUpdateNotice, null);
        const fixture = TestBed.createComponent(UpdateBarComponent);
        await fixture.whenStable();
        expect((fixture.nativeElement as HTMLElement).textContent?.trim()).toBe('');
    });

    it('QA 2026-12-06 re-test 2 (FR-018): while the bar is up, the page keeps a scroll padding of its height, so nothing scrolled into view lands under it', async () => {
        type Report = (entries: { contentRect: { height: number } }[]) => void;
        const observed: { report: Report } = { report: () => undefined };
        const disconnect = vi.fn();
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(callback: (entries: { contentRect: { height: number } }[]) => void) {
                    observed.report = callback;
                }
                observe(): void {
                    return undefined;
                }
                disconnect(): void {
                    disconnect();
                }
            },
        );
        store.overrideSelector(selectUpdateNotice, { kind: 'available' });
        const fixture = TestBed.createComponent(UpdateBarComponent);
        await fixture.whenStable();
        const root = document.documentElement;

        observed.report([{ contentRect: { height: 57 } }]);
        expect(root.style.scrollPaddingBottom).toBe('57px');
        observed.report([{ contentRect: { height: 0 } }]);
        expect(root.style.scrollPaddingBottom).toBe('');

        observed.report([{ contentRect: { height: 96 } }]);
        fixture.destroy();
        expect(disconnect).toHaveBeenCalledTimes(1);
        expect(root.style.scrollPaddingBottom).toBe('');
        vi.unstubAllGlobals();
    });
});
