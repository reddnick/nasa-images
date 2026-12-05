import { TestBed } from '@angular/core/testing';

import { APP_READY_ATTRIBUTE } from '../../../../core/lifecycle/takeover';

import { PrivacyPolicyPage } from './privacy-policy.page';

describe('PrivacyPolicyPage', () => {
    async function render(): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(PrivacyPolicyPage);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    it('FR-023: renders the policy with every section, without needing an account or the store', async () => {
        const host = await render();
        expect(host.querySelector('h1')?.textContent).toBe('Privacy Policy');
        expect([...host.querySelectorAll('h2')].map(heading => heading.textContent)).toEqual([
            'Without an account',
            'What we store when you have an account',
            'Why',
            'In your browser',
            'Who else gets your data',
            'How long we keep it',
            'Deleting everything',
            'If you forget your password',
            'Changes to this policy',
            'Contact',
        ]);
    });

    it('FR-023: states that nothing is shared and there are no analytics or ads', async () => {
        expect((await render()).textContent).toContain(
            'There are no analytics, no advertising and no third-party services in the account service.',
        );
    });

    describe('platform/prerender: the prebuilt policy taken over', () => {
        afterEach(() => vi.restoreAllMocks());

        it('FR-008: focuses the heading without scrolling when nothing has focus', async () => {
            const focus = vi.spyOn(HTMLElement.prototype, 'focus');
            const host = await render();
            const heading = host.querySelector('h1');
            expect(document.activeElement).toBe(heading);
            expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        });

        it('FR-008: no focus or scroll change when the reader already moved — a reader of the prebuilt page keeps their place', async () => {
            const link = document.body.appendChild(document.createElement('a'));
            link.href = '#contact';
            link.focus();
            const focus = vi.spyOn(HTMLElement.prototype, 'focus');
            await render();
            expect(document.activeElement).toBe(link);
            expect(focus).not.toHaveBeenCalled();
            link.remove();
        });

        it('auth FR-023: on a later page (a navigation inside the app) the heading takes focus as before', async () => {
            document.documentElement.setAttribute(APP_READY_ATTRIBUTE, '');
            const trigger = document.body.appendChild(document.createElement('button'));
            trigger.focus();
            const host = await render();
            expect(document.activeElement).toBe(host.querySelector('h1'));
            trigger.remove();
            document.documentElement.removeAttribute(APP_READY_ATTRIBUTE);
        });
    });
});
