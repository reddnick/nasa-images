import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { FormErrorSummaryComponent, FormErrorItem } from './form-error-summary.component';

describe('FormErrorSummaryComponent', () => {
    async function render(message: string, items: readonly FormErrorItem[] = []): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(FormErrorSummaryComponent);
        fixture.componentRef.setInput('message', message);
        fixture.componentRef.setInput('items', items);
        const host = fixture.nativeElement as HTMLElement;
        TestBed.inject(DOCUMENT).body.appendChild(host);
        await fixture.whenStable();
        return host;
    }

    afterEach(() => {
        for (const node of TestBed.inject(DOCUMENT).body.querySelectorAll('app-form-error-summary, input.target')) {
            node.remove();
        }
    });

    it('SC-008: is an alert that takes focus when it appears', async () => {
        const host = await render('The email or the password is not correct.');
        const alert = host.querySelector('[role="alert"]');
        expect(alert?.textContent).toContain('The email or the password is not correct.');
        expect(alert?.getAttribute('tabindex')).toBe('-1');
        expect(TestBed.inject(DOCUMENT).activeElement).toBe(alert);
    });

    it('SC-008: each item names a field and moves focus to it', async () => {
        const document = TestBed.inject(DOCUMENT);
        const target = document.createElement('input');
        target.id = 'sign-up-email';
        target.className = 'target';
        document.body.appendChild(target);

        const host = await render('Check the fields marked below.', [
            { fieldId: 'sign-up-email', message: 'Enter an email like name@example.com.' },
        ]);
        const item = [...host.querySelectorAll('button')].find(button =>
            button.textContent?.includes('Enter an email like name@example.com.'),
        );
        item?.click();
        expect(document.activeElement).toBe(target);
    });

    it('QA re-test 2026-12-04: takes focus once per submit — a change of its content while the user types does not', async () => {
        const document = TestBed.inject(DOCUMENT);
        const fixture = TestBed.createComponent(FormErrorSummaryComponent);
        fixture.componentRef.setInput('message', 'Check the fields marked below.');
        fixture.componentRef.setInput('items', [{ fieldId: 'a', message: 'Enter your email.' }]);
        fixture.componentRef.setInput('attempt', 1);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        await fixture.whenStable();
        const field = document.createElement('input');
        field.className = 'target';
        document.body.appendChild(field);
        field.focus();

        fixture.componentRef.setInput('items', [{ fieldId: 'b', message: 'Enter the password.' }]);
        fixture.componentRef.setInput('message', 'Something else.');
        await fixture.whenStable();
        expect(document.activeElement).toBe(field);

        fixture.componentRef.setInput('attempt', 2);
        await fixture.whenStable();
        expect(document.activeElement).toBe((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]'));
    });
});
