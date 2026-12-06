import { TestBed } from '@angular/core/testing';
import { Action } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { platformActions } from '../../state/platform.actions';
import { selectUpdateNotice } from '../../state/platform.selectors';

import { UpdateBarComponent } from './update-bar.component';

describe('UpdateBarComponent', () => {
    it('FR-014: shows the notice from the store, and Reload and Dismiss reach it', async () => {
        TestBed.configureTestingModule({ providers: [provideMockStore()] });
        const store = TestBed.inject(MockStore);
        store.overrideSelector(selectUpdateNotice, { kind: 'available' });
        const dispatched: Action[] = [];
        store.scannedActions$.subscribe(action => dispatched.push(action));
        const fixture = TestBed.createComponent(UpdateBarComponent);
        await fixture.whenStable();
        const host = fixture.nativeElement as HTMLElement;

        const buttons = Array.from(host.querySelectorAll('button'));
        buttons.find(b => /reload/i.test(b.textContent ?? ''))?.click();
        buttons.find(b => b.getAttribute('aria-label') === 'Dismiss')?.click();

        expect(dispatched).toContainEqual(platformActions.reloadClicked());
        expect(dispatched).toContainEqual(platformActions.noticeDismissed());
        store.resetSelectors();
    });
});
