import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AsyncStateComponent, AsyncStateKind } from './async-state.component';

describe('AsyncStateComponent', () => {
    let fixture: ComponentFixture<AsyncStateComponent>;

    async function render(
        kind: AsyncStateKind,
        inputs: { title?: string; message?: string } = {},
    ): Promise<HTMLElement> {
        fixture = TestBed.createComponent(AsyncStateComponent);
        fixture.componentRef.setInput('kind', kind);
        for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [AsyncStateComponent] }).compileComponents();
    });

    it('FR-018: the hint state shows the title and message as plain guidance', async () => {
        const host = await render('hint', {
            title: 'Type at least 2 characters',
            message: 'Results appear as you type.',
        });
        expect(host.textContent).toContain('Type at least 2 characters');
        expect(host.textContent).toContain('Results appear as you type.');
        expect(host.querySelector('[role="status"]')).toBeNull();
        expect(host.querySelector('button')).toBeNull();
    });

    it('FR-018: the loading state is a status region with an accessible label', async () => {
        const host = await render('loading', { title: 'Searching…' });
        const status = host.querySelector('[role="status"]');
        expect(status).not.toBeNull();
        expect(status?.textContent).toContain('Searching…');
    });

    it('FR-020: the empty state names what matched nothing', async () => {
        const host = await render('empty', { title: 'No results for "xqzv"', message: 'Try another phrase.' });
        expect(host.textContent).toContain('No results for "xqzv"');
        expect(host.querySelector('button')).toBeNull();
    });

    it('FR-018, FR-019: the error state is an alert with a Try again button that emits retry', async () => {
        const host = await render('error', { title: 'Something went wrong', message: 'The image library is busy.' });
        const retried = vi.fn();
        fixture.componentInstance.retry.subscribe(retried);

        const alert = host.querySelector('[role="alert"]');
        expect(alert?.textContent).toContain('The image library is busy.');

        const button = host.querySelector('button');
        expect(button?.textContent?.trim()).toBe('Try again');
        button?.click();
        expect(retried).toHaveBeenCalledTimes(1);
    });

    it('FR-019: the retry label can be changed by the caller', async () => {
        fixture = TestBed.createComponent(AsyncStateComponent);
        fixture.componentRef.setInput('kind', 'error');
        fixture.componentRef.setInput('title', 'Could not load more');
        fixture.componentRef.setInput('retryLabel', 'Load again');
        await fixture.whenStable();
        expect((fixture.nativeElement as HTMLElement).querySelector('button')?.textContent?.trim()).toBe('Load again');
    });
});
