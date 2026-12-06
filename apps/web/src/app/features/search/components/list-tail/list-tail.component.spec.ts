import { ComponentFixture, TestBed } from '@angular/core/testing';

import { createAppError } from '../../../../core/error/app-error';
import { Tail } from '../../state/search.reducer';

import { ListTailComponent } from './list-tail.component';

describe('ListTailComponent', () => {
    let fixture: ComponentFixture<ListTailComponent>;
    let host: HTMLElement;

    async function render(
        tail: Tail,
        counts: { loaded: number; total: number } | null = { loaded: 50, total: 20_299 },
    ): Promise<void> {
        fixture = TestBed.createComponent(ListTailComponent);
        fixture.componentRef.setInput('tail', tail);
        fixture.componentRef.setInput('counts', counts);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [ListTailComponent] }).compileComponents();
    });

    it('FR-010: shows how many rows are loaded out of how many matches', async () => {
        await render({ kind: 'idle' });
        expect(host.textContent?.replace(/\s+/g, ' ')).toContain('50 of 20,299');
    });

    it('FR-010: an idle tail shows nothing but the counts', async () => {
        await render({ kind: 'idle' });
        expect(host.querySelector('[role="status"]')).toBeNull();
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(host.querySelector('button')).toBeNull();
    });

    it('FR-009: a loading tail is a status region saying more is on its way', async () => {
        await render({ kind: 'loading' });
        expect(host.querySelector('[role="status"]')?.textContent).toMatch(/loading more/i);
    });

    it('FR-010: the end of the list is marked', async () => {
        await render({ kind: 'end' }, { loaded: 20_299, total: 20_299 });
        expect(host.textContent).toMatch(/end of results/i);
        expect(host.querySelector('button')).toBeNull();
    });

    it('FR-011: the browse cap says how many were shown and suggests a narrower phrase', async () => {
        await render({ kind: 'capped', shown: 10_000 }, { loaded: 10_000, total: 20_299 });
        const text = host.textContent?.replace(/\s+/g, ' ') ?? '';
        expect(text).toContain('10,000');
        expect(text).toMatch(/narrow/i);
    });

    it('FR-019: a failed tail is an alert with the message and a Try again that emits retry', async () => {
        const error = createAppError('network.unavailable', { status: 503 });
        await render({ kind: 'error', error });
        const retried = vi.fn();
        fixture.componentInstance.retry.subscribe(retried);

        expect(host.querySelector('[role="alert"]')?.textContent).toContain(error.message);
        const button = host.querySelector('button');
        expect(button?.textContent?.trim()).toBe('Try again');
        button?.click();
        expect(retried).toHaveBeenCalledTimes(1);
    });

    it('FR-010: without counts nothing is rendered for them', async () => {
        await render({ kind: 'idle' }, null);
        expect(host.textContent?.trim()).toBe('');
    });

    it('PWA FR-009: offline past the saved batch, the tail says more results need a connection, with no retry', async () => {
        await render({ kind: 'needs-connection' });
        expect(host.querySelector('[role="status"]')?.textContent).toContain('More results need a connection');
        expect(host.querySelector('button')).toBeNull();
    });
});
