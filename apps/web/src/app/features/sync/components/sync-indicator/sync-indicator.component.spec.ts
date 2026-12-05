import { DOCUMENT } from '@angular/common';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { PAGE_RELOAD } from '../../../../core/lifecycle/page-reload.token';
import { SyncPhase } from '../../data/sync.models';
import { initialSyncState, SYNC_FEATURE_KEY, SyncState } from '../../state/sync.reducer';

import { SyncIndicatorComponent } from './sync-indicator.component';

const T0 = Date.UTC(2026, 11, 4, 9, 30);

@Component({ template: '' })
class SignInStubPage {}

/** Lets the app's first navigation end when the test says (it may end after the user opened the panel). */
const firstNavigation: { finish: (() => void) | null } = { finish: null };
const finishFirstNavigation = (): void => firstNavigation.finish?.();

describe('SyncIndicatorComponent', () => {
    let store: MockStore;
    let fixture: ComponentFixture<SyncIndicatorComponent>;
    let reload: ReturnType<typeof vi.fn>;

    async function render(phase: SyncPhase | null, extra: Partial<SyncState> = {}): Promise<HTMLElement> {
        reload = vi.fn();
        await TestBed.configureTestingModule({
            imports: [SyncIndicatorComponent],
            providers: [
                provideRouter([
                    { path: 'account/sign-in', component: SignInStubPage },
                    {
                        path: 'search',
                        component: SignInStubPage,
                        canActivate: [
                            (): Promise<boolean> =>
                                new Promise(resolve => (firstNavigation.finish = (): void => resolve(true))),
                        ],
                    },
                ]),
                { provide: PAGE_RELOAD, useValue: reload },
                provideMockStore({
                    initialState:
                        phase === null
                            ? {}
                            : { [SYNC_FEATURE_KEY]: { ...initialSyncState, owner: 'acc-1', phase, ...extra } },
                }),
            ],
        }).compileComponents();
        store = TestBed.inject(MockStore);
        fixture = TestBed.createComponent(SyncIndicatorComponent);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    const button = (host: HTMLElement): HTMLButtonElement | null => host.querySelector('button');
    const live = (host: HTMLElement): string => host.querySelector('[aria-live="polite"]')?.textContent?.trim() ?? '';

    async function open(host: HTMLElement): Promise<HTMLElement | null> {
        button(host)?.click();
        await fixture.whenStable();
        return host.querySelector('[role="region"]');
    }

    it('FR-001, FR-020: without sync — signed out, or before sync has loaded — nothing is shown', async () => {
        expect((await render({ status: 'off' })).textContent?.trim()).toBe('');
        TestBed.resetTestingModule();
        expect((await render(null)).textContent?.trim()).toBe('');
    });

    it('FR-020: sending shows a spinner and says so', async () => {
        const host = await render({ status: 'sending' });
        expect(host.querySelector('mat-spinner')).not.toBeNull();
        expect(button(host)?.getAttribute('aria-label')).toBe('Sync: Sending…');
        expect(live(host)).toBe('Sending…');
    });

    it('FR-020: up to date, with the time of the last success in the panel; Escape closes it', async () => {
        const host = await render({ status: 'up-to-date' }, { lastSuccessAt: T0 });
        expect(live(host)).toBe('Up to date');
        expect(host.querySelector('mat-spinner')).toBeNull();
        const panel = await open(host);
        expect(button(host)?.getAttribute('aria-expanded')).toBe('true');
        expect(panel?.textContent).toMatch(/last synced/i);
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await fixture.whenStable();
        expect(host.querySelector('[role="region"]')).toBeNull();
    });

    it('FR-015, FR-020: waiting offline says how many changes wait', async () => {
        const host = await render({ status: 'waiting', reason: 'offline' }, { pending: 3 });
        expect(live(host)).toBe('Waiting — offline');
        expect((await open(host))?.textContent).toContain('3 changes will be sent when the connection returns.');
    });

    it('FR-027: waiting for the quota says so', async () => {
        const host = await render({ status: 'waiting', reason: 'quota' }, { pending: 2, held: 2 });
        expect(live(host)).toBe('Waiting — over the quota');
    });

    it('FR-017, FR-020: a failure that needs the user says what to do — sign in again, back to this page', async () => {
        const host = await render({ status: 'failed', reason: 'session-expired', retryAt: null });
        expect(live(host)).toBe('Sync paused — sign in again');
        const link = (await open(host))?.querySelector('a');
        expect(link?.textContent?.trim()).toBe('Sign in again');
        expect(link?.getAttribute('href')).toMatch(/^\/account\/sign-in\?returnUrl=/);
    });

    it('FR-026: data this version cannot read asks for a reload', async () => {
        const host = await render({ status: 'failed', reason: 'unreadable', retryAt: null });
        const panel = await open(host);
        const action = [...(panel?.querySelectorAll('button') ?? [])].find(b => b.textContent?.trim() === 'Reload');
        action?.click();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    describe('QA 2026-12-05 re-test 3 BUG (Low): the panel closes like a disclosure popup', () => {
        const PAUSED: SyncPhase = { status: 'failed', reason: 'session-expired', retryAt: null };

        /** A control of the page outside the indicator, where focus and clicks can land. */
        function outside(): HTMLButtonElement {
            const doc = TestBed.inject(DOCUMENT);
            const control = doc.createElement('button');
            control.textContent = 'Elsewhere';
            doc.body.append(control);
            return control;
        }

        it('FR-020: its own "Sign in again" link closes it, and the sign-in page opens unobstructed', async () => {
            const host = await render(PAUSED);
            const link = (await open(host))?.querySelector('a');
            link?.click();
            await fixture.whenStable();
            expect(host.querySelector('[role="region"]')).toBeNull();
            expect(button(host)?.getAttribute('aria-expanded')).toBe('false');
        });

        it("QA 2026-12-05 panel race: the app's first navigation, under way when the panel opens, does not close it; a later one does", async () => {
            const host = await render(PAUSED);
            const router = TestBed.inject(Router);
            firstNavigation.finish = null;
            const first = router.navigateByUrl('/search');
            await vi.waitFor(() => expect(firstNavigation.finish).not.toBeNull());
            // The user opens the panel while that navigation is still resolving (a lazy route, a guard).
            button(host)?.click();
            fixture.detectChanges();
            expect(host.querySelector('[role="region"]')).not.toBeNull();
            finishFirstNavigation();
            await first;
            await fixture.whenStable();
            expect(host.querySelector('[role="region"]')).not.toBeNull();
            expect(button(host)?.getAttribute('aria-expanded')).toBe('true');

            await router.navigateByUrl('/account/sign-in');
            await fixture.whenStable();
            expect(host.querySelector('[role="region"]')).toBeNull();
        });

        it('FR-020: any navigation closes it', async () => {
            const host = await render(PAUSED);
            await open(host);
            await TestBed.inject(Router).navigateByUrl('/account/sign-in');
            await fixture.whenStable();
            expect(host.querySelector('[role="region"]')).toBeNull();
        });

        it('keyboard: Escape closes it wherever focus is, and focus returns to the Sync button', async () => {
            const host = await render(PAUSED);
            await open(host);
            const elsewhere = outside();
            elsewhere.focus();
            elsewhere.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await fixture.whenStable();
            expect(host.querySelector('[role="region"]')).toBeNull();
            expect(TestBed.inject(DOCUMENT).activeElement).toBe(button(host));
            elsewhere.remove();
        });

        it('a click outside closes it; a click inside keeps it open', async () => {
            const host = await render(PAUSED);
            const panel = await open(host);
            panel?.querySelector('p')?.click();
            await fixture.whenStable();
            expect(host.querySelector('[role="region"]')).not.toBeNull();
            const elsewhere = outside();
            elsewhere.click();
            await fixture.whenStable();
            expect(host.querySelector('[role="region"]')).toBeNull();
            expect(button(host)?.getAttribute('aria-expanded')).toBe('false');
            elsewhere.remove();
        });
    });

    it('FR-016: an account out of reach needs no action', async () => {
        const host = await render({ status: 'failed', reason: 'unavailable', retryAt: T0 });
        const panel = await open(host);
        expect(panel?.textContent).toMatch(/sent automatically/i);
        expect(panel?.querySelector('a, button')).toBeNull();
    });

    it('SC-008: the label follows the state as it changes', async () => {
        const host = await render({ status: 'sending' });
        store.setState({
            [SYNC_FEATURE_KEY]: {
                ...initialSyncState,
                owner: 'acc-1',
                phase: { status: 'waiting', reason: 'offline' },
            },
        });
        await fixture.whenStable();
        expect(live(host)).toBe('Waiting — offline');
    });
});
