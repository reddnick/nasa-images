import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { selectIsOfflineIndicatorShown } from '../../state/platform.selectors';

import { OfflineStatusComponent } from './offline-status.component';

describe('OfflineStatusComponent', () => {
    it('FR-019: shows the indicator the store asks for, and follows it', async () => {
        TestBed.configureTestingModule({ providers: [provideMockStore()] });
        const store = TestBed.inject(MockStore);
        const shown = store.overrideSelector(selectIsOfflineIndicatorShown, true);
        const fixture = TestBed.createComponent(OfflineStatusComponent);
        await fixture.whenStable();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[role="status"]')?.textContent?.trim()).toBe('Offline');

        shown.setResult(false);
        store.refreshState();
        await fixture.whenStable();
        expect(host.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
        store.resetSelectors();
    });
});
