import { Component, DOCUMENT, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PRECONNECT_REFRESH_MS, PreconnectOnFocusDirective } from './preconnect-on-focus.directive';

const ORIGIN = 'https://api.example.test';

@Component({
    imports: [PreconnectOnFocusDirective],
    template: `@if (shown()) {
        <div [appPreconnectOnFocus]="origin"><input aria-label="Phrase" /></div>
    }`,
})
class HostComponent {
    readonly origin = ORIGIN;
    readonly shown = signal(true);
}

describe('PreconnectOnFocusDirective', () => {
    let fixture: ComponentFixture<HostComponent>;
    let head: HTMLHeadElement;

    const links = (): HTMLLinkElement[] =>
        Array.from(head.querySelectorAll<HTMLLinkElement>(`link[rel="preconnect"][href="${ORIGIN}"]`));
    const field = (): HTMLInputElement => {
        const input = (fixture.nativeElement as HTMLElement).querySelector('input');
        if (!input) throw new Error('no input');
        return input;
    };

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(0);
        fixture = TestBed.createComponent(HostComponent);
        await fixture.whenStable();
        head = TestBed.inject(DOCUMENT).head;
    });

    afterEach(() => {
        fixture.destroy();
        vi.useRealTimers();
    });

    it('adds a CORS preconnect to the origin when the field takes focus', () => {
        expect(links()).toHaveLength(0);
        field().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        expect(links()).toHaveLength(1);
        expect(links()[0]?.getAttribute('crossorigin')).toBe('');
    });

    it('does not churn the hint while it is fresh', () => {
        field().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        const first = links()[0];
        vi.setSystemTime(PRECONNECT_REFRESH_MS - 1);
        field().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        field().dispatchEvent(new Event('input', { bubbles: true }));
        expect(links()).toEqual([first]);
    });

    it('replaces a stale hint on the next focus or keystroke, so the browser connects again', () => {
        field().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        const first = links()[0];
        vi.setSystemTime(PRECONNECT_REFRESH_MS);
        field().dispatchEvent(new Event('input', { bubbles: true }));
        expect(links()).toHaveLength(1);
        expect(links()[0]).not.toBe(first);
    });

    it('removes its hint when the field goes away', async () => {
        field().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        fixture.componentInstance.shown.set(false);
        await fixture.whenStable();
        expect(links()).toHaveLength(0);
    });
});
