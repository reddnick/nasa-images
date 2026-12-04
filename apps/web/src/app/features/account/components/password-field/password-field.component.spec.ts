import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';

import { PasswordFieldComponent } from './password-field.component';

describe('PasswordFieldComponent', () => {
    async function render(
        inputs: Partial<{ error: string | null; hint: string | null; readonly: boolean }> = {},
    ): Promise<{
        host: HTMLElement;
        control: FormControl<string>;
        set: (name: string, value: unknown) => Promise<void>;
    }> {
        const fixture = TestBed.createComponent(PasswordFieldComponent);
        const control = new FormControl('', { nonNullable: true });
        fixture.componentRef.setInput('control', control);
        fixture.componentRef.setInput('label', 'Password');
        fixture.componentRef.setInput('inputId', 'sign-in-password');
        fixture.componentRef.setInput('autocomplete', 'current-password');
        for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
        await fixture.whenStable();
        const set = async (name: string, value: unknown): Promise<void> => {
            fixture.componentRef.setInput(name, value);
            await fixture.whenStable();
        };
        return { host: fixture.nativeElement as HTMLElement, control, set };
    }

    const field = (host: HTMLElement): HTMLInputElement => {
        const input = host.querySelector<HTMLInputElement>('input#sign-in-password');
        if (!input) throw new Error('no password input');
        return input;
    };
    const toggle = (host: HTMLElement): HTMLButtonElement => {
        const button = host.querySelector<HTMLButtonElement>('button[aria-label="Show password"]');
        if (!button) throw new Error('no toggle');
        return button;
    };

    it('FR-018: is masked by default, labelled, with the given autocomplete', async () => {
        const { host } = await render();
        expect(field(host).type).toBe('password');
        expect(field(host).getAttribute('autocomplete')).toBe('current-password');
        expect(host.querySelector('label')?.textContent).toContain('Password');
    });

    it('SC-008: the show/hide toggle is a pressed-state button and reveals the text only on request', async () => {
        const { host } = await render();
        expect(toggle(host).getAttribute('aria-pressed')).toBe('false');
        toggle(host).click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(toggle(host).getAttribute('aria-pressed')).toBe('true');
        expect(field(host).type).toBe('text');
    });

    it('FR-003: the value is kept exactly as typed, spaces included', async () => {
        const { host, control } = await render();
        field(host).value = '  secret  ';
        field(host).dispatchEvent(new Event('input'));
        expect(control.value).toBe('  secret  ');
    });

    it('SC-008: an error is shown and tied to the input; a hint shows otherwise', async () => {
        const { host, set } = await render({ hint: '8 to 128 characters.' });
        expect(host.textContent).toContain('8 to 128 characters.');
        await set('error', 'Use at least 8 characters.');
        const error = host.querySelector('mat-error');
        expect(error?.textContent).toContain('Use at least 8 characters.');
        expect(field(host).getAttribute('aria-describedby')).toContain(error?.id ?? 'missing');
        expect(field(host).getAttribute('aria-invalid')).toBe('true');
    });

    it('is read-only while its form is busy', async () => {
        const { host } = await render({ readonly: true });
        expect(field(host).readOnly).toBe(true);
    });
});
