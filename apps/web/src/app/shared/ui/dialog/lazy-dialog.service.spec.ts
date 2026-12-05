import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom, NEVER, of, Subject, throwError } from 'rxjs';

import { AppLogger } from '../../../core/logging/app-logger';

import { LazyDialog } from './lazy-dialog.service';

@Component({ template: '<p>opened</p>' })
class OpenedComponent {}

describe('LazyDialog', () => {
    let lazy: LazyDialog;
    let warn: ReturnType<typeof vi.fn>;
    let announce: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        warn = vi.fn();
        announce = vi.fn((): Promise<void> => Promise.resolve());
        TestBed.configureTestingModule({
            providers: [
                { provide: AppLogger, useValue: { warn, error: vi.fn() } },
                { provide: LiveAnnouncer, useValue: { announce } },
            ],
        });
        lazy = TestBed.inject(LazyDialog);
    });

    afterEach(() => TestBed.inject(MatDialog).closeAll());

    describe('open', () => {
        it('perf item 4: opens the component through the root MatDialog, loaded on first use', async () => {
            const ref = await firstValueFrom(lazy.open(OpenedComponent, { data: 'x', restoreFocus: true }));
            expect(ref.componentInstance).toBeInstanceOf(OpenedComponent);
            expect(TestBed.inject(MatDialog).openDialogs).toEqual([ref]);
        });

        it('perf item 4: takes a component that is still loading and opens it once it arrives', async () => {
            const component$ = new Subject<typeof OpenedComponent>();
            const opened = firstValueFrom(lazy.open(component$, {}));
            component$.next(OpenedComponent);
            expect((await opened).componentInstance).toBeInstanceOf(OpenedComponent);
        });

        it('fails when the component cannot load, so the caller can answer the click', async () => {
            await expect(
                firstValueFrom(
                    lazy.open(
                        throwError(() => new Error('ChunkLoadError')),
                        {},
                    ),
                ),
            ).rejects.toThrow('ChunkLoadError');
            expect(TestBed.inject(MatDialog).openDialogs).toEqual([]);
        });
    });

    describe('confirm', () => {
        function answering(result: unknown): ReturnType<typeof vi.spyOn> {
            const ref = { beforeClosed: () => of(result), afterClosed: () => NEVER } as unknown as MatDialogRef<
                unknown,
                unknown
            >;
            return vi.spyOn(lazy, 'open').mockReturnValue(of(ref));
        }

        it('FR-020: shows the question in the confirm dialog and answers yes on the confirming button', async () => {
            const answer = firstValueFrom(lazy.confirm({ title: 'Clear the history?', confirmLabel: 'Clear' }));
            await vi.waitFor(() => expect(document.querySelector('h2')?.textContent).toContain('Clear the history?'));
            const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('mat-dialog-actions button'));
            expect(buttons.map(b => b.textContent?.trim())).toEqual(['Cancel', 'Clear']);
            buttons[1]?.click();
            expect(await answer).toBe(true);
        });

        it('QA re-test BUG-1 (FR-020, FR-021): answers the moment the dialog starts closing, not after its animation', () => {
            answering(true);
            const answers: boolean[] = [];
            lazy.confirm({ title: 'Sure?' }).subscribe(answer => answers.push(answer));
            expect(answers).toEqual([true]);
        });

        it('FR-020: Escape, the backdrop or Cancel are all a no', () => {
            for (const result of [undefined, false, 'something else']) {
                answering(result);
                const answers: boolean[] = [];
                lazy.confirm({ title: 'Sure?' }).subscribe(answer => answers.push(answer));
                expect(answers).toEqual([false]);
            }
        });

        it('FR-020: opens with the data, focus restored on close and a 28rem width', () => {
            const open = answering(true);
            lazy.confirm({ title: 'Sure?', confirmLabel: 'Yes' }).subscribe();
            expect(open).toHaveBeenCalledWith(expect.anything(), {
                data: { title: 'Sure?', confirmLabel: 'Yes' },
                restoreFocus: true,
                maxWidth: '28rem',
            });
        });

        it('perf item 4: a question that cannot load is a no — logged and announced, never silent', async () => {
            vi.spyOn(lazy, 'open').mockReturnValue(throwError(() => new Error('ChunkLoadError')));
            expect(await firstValueFrom(lazy.confirm({ title: 'Clear the history?' }))).toBe(false);
            expect(warn).toHaveBeenCalledWith(
                expect.stringMatching(/could not open/i),
                expect.objectContaining({ title: 'Clear the history?' }),
            );
            expect(announce).toHaveBeenCalledWith(expect.stringMatching(/could not open/i));
        });
    });
});
