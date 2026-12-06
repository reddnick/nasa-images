import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AccountHeader } from '../../state/account.selectors';

import { AccountMenuComponent } from './account-menu.component';

describe('AccountMenuComponent', () => {
    async function render(
        header: AccountHeader,
        offline = false,
    ): Promise<{
        host: HTMLElement;
        component: AccountMenuComponent;
        open: () => Promise<HTMLElement[]>;
    }> {
        TestBed.configureTestingModule({ providers: [provideRouter([])] });
        const fixture = TestBed.createComponent(AccountMenuComponent);
        fixture.componentRef.setInput('header', header);
        fixture.componentRef.setInput('offline', offline);
        await fixture.whenStable();
        const host = fixture.nativeElement as HTMLElement;
        const open = async (): Promise<HTMLElement[]> => {
            host.querySelector<HTMLButtonElement>('button')?.click();
            await fixture.whenStable();
            return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        };
        return { host, component: fixture.componentInstance, open };
    }

    const trigger = (host: HTMLElement): HTMLButtonElement => {
        const button = host.querySelector<HTMLButtonElement>('button');
        if (!button) throw new Error('no menu button');
        return button;
    };
    const texts = (items: HTMLElement[]): string[] => items.map(item => item.textContent?.trim() ?? '');

    it('FR-009: signed out, the one button says "Not signed in" and offers sign-in, sign-up and the policy', async () => {
        const { host, open } = await render({ status: 'signed-out' });
        expect(trigger(host).textContent).toContain('Not signed in');
        expect(trigger(host).getAttribute('aria-label')).toBe('Account: not signed in');
        const items = await open();
        expect(texts(items)).toEqual(['Sign in', 'Create account', 'Privacy policy']);
        expect(items.map(item => item.getAttribute('href'))).toEqual([
            '/account/sign-in',
            '/account/sign-up',
            '/privacy',
        ]);
    });

    it('FR-009: signed in, the button shows the email and names it in full; the menu has account and sign-out', async () => {
        const { host, open } = await render({ status: 'signed-in', email: 'ann@example.com' });
        expect(trigger(host).textContent).toContain('ann@example.com');
        expect(trigger(host).getAttribute('aria-label')).toBe('Account: signed in as ann@example.com');
        expect(texts(await open())).toEqual(['Account', 'Sign out', 'Privacy policy']);
    });

    it('FR-010: "Sign out" asks to sign out', async () => {
        const { component, open } = await render({ status: 'signed-in', email: 'ann@example.com' });
        const signOut = vi.fn();
        component.signOut.subscribe(signOut);
        (await open()).find(item => item.textContent?.includes('Sign out'))?.click();
        expect(signOut).toHaveBeenCalledTimes(1);
    });

    it('loading: while the session is checked the button shows a labelled spinner', async () => {
        const { host } = await render({ status: 'checking' });
        expect(trigger(host).getAttribute('aria-label')).toBe('Account: checking sign-in');
        expect(host.querySelector('[role="progressbar"]')).not.toBeNull();
    });

    it('FR-022: unavailable, the button says so and the menu offers "Try again"', async () => {
        const { host, component, open } = await render({ status: 'unavailable' });
        expect(trigger(host).textContent).toContain('Account unavailable');
        const retry = vi.fn();
        component.retry.subscribe(retry);
        const items = await open();
        expect(texts(items)).toEqual(['Try again', 'Privacy policy']);
        items[0]?.click();
        expect(retry).toHaveBeenCalledTimes(1);
    });

    describe('a lazy menu panel (review finding 5)', () => {
        it('the panel and its menu code are not rendered until the button is used', async () => {
            const { host } = await render({ status: 'signed-out' });
            expect(host.querySelector('app-account-menu-panel')).toBeNull();
            expect(trigger(host).getAttribute('aria-haspopup')).toBe('menu');
            expect(trigger(host).getAttribute('aria-expanded')).toBe('false');
        });

        it('SC-008: the first use opens the menu at once, focus inside it, and the button says it is expanded', async () => {
            const { host, open } = await render({ status: 'signed-in', email: 'ann@example.com' });
            const items = await open();
            expect(texts(items)).toEqual(['Account', 'Sign out', 'Privacy policy']);
            expect(host.querySelector('app-account-menu-panel')).not.toBeNull();
            expect(trigger(host).getAttribute('aria-expanded')).toBe('true');
            expect(items).toContain(document.activeElement);
        });
    });

    it('PWA FR-024 (changed 2026-12-06): unavailable while offline, the menu also offers "Sign out", which asks to sign out', async () => {
        const { component, open } = await render({ status: 'unavailable' }, true);
        const signOut = vi.fn();
        component.signOut.subscribe(signOut);
        const items = await open();
        expect(texts(items)).toEqual(['Try again', 'Sign out', 'Privacy policy']);
        items.find(item => item.textContent?.includes('Sign out'))?.click();
        expect(signOut).toHaveBeenCalledTimes(1);
    });

    it('PWA FR-024 (changed 2026-12-06): unavailable online — the service is down — the menu stays as it was', async () => {
        const { open } = await render({ status: 'unavailable' }, false);
        expect(texts(await open())).toEqual(['Try again', 'Privacy policy']);
    });
});
