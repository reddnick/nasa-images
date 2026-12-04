import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { AppComponent } from './app.component';
import { accountActions, AccountHeader, selectAccountHeader } from './features/account';

describe('AppComponent', () => {
    let store: MockStore;
    /** The menu panel is lazy (@defer): its first use renders after the fixture settles. */
    let stable: () => Promise<unknown> = () => Promise.resolve();

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AppComponent],
            providers: [provideRouter([]), provideMockStore()],
        }).compileComponents();
        store = TestBed.inject(MockStore);
        store.overrideSelector(selectAccountHeader, { status: 'signed-out' });
    });

    // overrideSelector changes the global selector for good; other spec files share it (test isolation).
    afterEach(() => store.resetSelectors());

    async function render(header?: AccountHeader): Promise<HTMLElement> {
        if (header) store.overrideSelector(selectAccountHeader, header);
        const fixture = TestBed.createComponent(AppComponent);
        await fixture.whenStable();
        stable = () => fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    it('renders the app name in a header link to the start page', async () => {
        const link = (await render()).querySelector('header a');
        expect(link?.textContent).toContain('NASA Image Search');
        expect(link?.getAttribute('href')).toBe('/');
    });

    it('hosts the routed page in a main landmark', async () => {
        expect((await render()).querySelector('main router-outlet')).not.toBeNull();
    });

    it('FR-009: the header says whether this device is signed in, and as whom', async () => {
        expect((await render()).querySelector('header button')?.textContent).toContain('Not signed in');
        expect(
            (await render({ status: 'signed-in', email: 'ann@example.com' })).querySelector('header button')
                ?.textContent,
        ).toContain('ann@example.com');
    });

    it('FR-010: "Sign out" in the header menu asks to sign out', async () => {
        const dispatch = vi.spyOn(store, 'dispatch');
        const host = await render({ status: 'signed-in', email: 'ann@example.com' });
        host.querySelector<HTMLButtonElement>('header button')?.click();
        await stable();
        [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
            .find(item => item.textContent?.includes('Sign out'))
            ?.click();
        expect(dispatch).toHaveBeenCalledWith(accountActions.signOutRequested());
    });

    it('FR-022: "Try again" in the header menu re-checks the session', async () => {
        const dispatch = vi.spyOn(store, 'dispatch');
        const host = await render({ status: 'unavailable' });
        host.querySelector<HTMLButtonElement>('header button')?.click();
        await stable();
        [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
            .find(item => item.textContent?.includes('Try again'))
            ?.click();
        expect(dispatch).toHaveBeenCalledWith(accountActions.sessionCheckRequested());
    });
});
