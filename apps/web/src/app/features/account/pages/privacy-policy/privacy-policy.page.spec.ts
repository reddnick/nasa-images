import { TestBed } from '@angular/core/testing';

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
});
