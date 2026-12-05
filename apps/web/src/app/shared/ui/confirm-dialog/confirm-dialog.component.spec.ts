import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { NEVER, of } from 'rxjs';

import { ConfirmDialogComponent, ConfirmDialogData, openConfirm } from './confirm-dialog.component';

describe('ConfirmDialogComponent', () => {
    let fixture: ComponentFixture<ConfirmDialogComponent>;
    let host: HTMLElement;
    let close: ReturnType<typeof vi.fn>;

    async function render(data: ConfirmDialogData): Promise<void> {
        close = vi.fn();
        await TestBed.configureTestingModule({
            imports: [ConfirmDialogComponent],
            providers: [
                { provide: MAT_DIALOG_DATA, useValue: data },
                { provide: MatDialogRef, useValue: { close } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(ConfirmDialogComponent);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
    }

    const buttons = (): HTMLButtonElement[] => Array.from(host.querySelectorAll('button'));

    it('FR-020: shows the question, the explanation and the two choices', async () => {
        await render({
            title: 'Clear the history?',
            message: 'All remembered phrases are removed.',
            confirmLabel: 'Clear',
        });
        expect(host.querySelector('h2')?.textContent).toContain('Clear the history?');
        expect(host.textContent).toContain('All remembered phrases are removed.');
        expect(buttons().map(b => b.textContent?.trim())).toEqual(['Cancel', 'Clear']);
    });

    it('FR-020 (changed 2026-12-03): the dialog starts on the choice that changes nothing', async () => {
        await render({ title: 'Clear the history?', confirmLabel: 'Clear' });
        const [cancel, confirm] = buttons();
        expect(cancel?.hasAttribute('cdkfocusinitial')).toBe(true);
        expect(confirm?.hasAttribute('cdkfocusinitial')).toBe(false);
    });

    it('FR-020: confirming closes with true, cancelling with false', async () => {
        await render({ title: 'Sure?' });
        const [cancel, confirm] = buttons();
        confirm?.click();
        expect(close).toHaveBeenLastCalledWith(true);
        cancel?.click();
        expect(close).toHaveBeenLastCalledWith(false);
    });

    it('FR-020: labels fall back to Confirm and Cancel, and the message is optional', async () => {
        await render({ title: 'Sure?' });
        expect(buttons().map(b => b.textContent?.trim())).toEqual(['Cancel', 'Confirm']);
        expect(host.querySelector('mat-dialog-content')?.textContent?.trim()).toBe('');
    });
});

describe('openConfirm', () => {
    function fakeDialog(result: unknown): MatDialog {
        const ref = { beforeClosed: () => of(result), afterClosed: () => NEVER };
        return { open: vi.fn(() => ref) } as unknown as MatDialog;
    }

    it('QA re-test BUG-1 (FR-020, FR-021): answers the moment the dialog starts closing, not after its animation', () => {
        const answers: boolean[] = [];
        openConfirm(fakeDialog(true), { title: 'Sure?' }).subscribe(answer => answers.push(answer));
        expect(answers).toEqual([true]);
    });

    it('sync QA 2026-12-05 BUG 1: a question nobody waits for any more is closed; an answered one is left alone', () => {
        const close = vi.fn();
        const unanswered = { open: vi.fn(() => ({ beforeClosed: () => NEVER, close })) } as unknown as MatDialog;
        openConfirm(unanswered, { title: 'Sure?' }).subscribe().unsubscribe();
        expect(close).toHaveBeenCalledTimes(1);

        const answered = { open: vi.fn(() => ({ beforeClosed: () => of(true), close })) } as unknown as MatDialog;
        openConfirm(answered, { title: 'Sure?' }).subscribe().unsubscribe();
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('FR-020: Escape, the backdrop or Cancel are all a no', () => {
        for (const result of [undefined, false, 'something else']) {
            const answers: boolean[] = [];
            openConfirm(fakeDialog(result), { title: 'Sure?' }).subscribe(answer => answers.push(answer));
            expect(answers).toEqual([false]);
        }
    });
});
