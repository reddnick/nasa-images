import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom, NEVER, of, Subject, throwError } from 'rxjs';

import { WHEN_IDLE } from '../../../core/lifecycle/when-idle.token';
import { AppLogger } from '../../../core/logging/app-logger';

import { DIALOG_LOADERS, DialogLoaders } from './dialog-loaders';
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

        it('sync QA 2026-12-05 BUG 1: a question nobody waits for any more is closed; an answered one is left alone', () => {
            const close = vi.fn();
            const unanswered = { beforeClosed: () => NEVER, close } as unknown as MatDialogRef<unknown, unknown>;
            const open = vi.spyOn(lazy, 'open').mockReturnValue(of(unanswered));
            lazy.confirm({ title: 'Sure?' }).subscribe().unsubscribe();
            expect(close).toHaveBeenCalledTimes(1);

            const answered = { beforeClosed: () => of(true), close } as unknown as MatDialogRef<unknown, unknown>;
            open.mockReturnValue(of(answered));
            lazy.confirm({ title: 'Sure?' }).subscribe().unsubscribe();
            expect(close).toHaveBeenCalledTimes(1);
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

    describe('prefetchWhenIdle (owner 2026-12-05: "Yes, load in the background")', () => {
        let idleTasks: (() => void)[];
        let cancel: ReturnType<typeof vi.fn>;
        let loads: { dialog: number; confirm: number };
        let failNextDialog: boolean;

        beforeEach(() => {
            TestBed.resetTestingModule();
            idleTasks = [];
            cancel = vi.fn();
            loads = { dialog: 0, confirm: 0 };
            failNextDialog = false;
            const loaders: DialogLoaders = {
                dialog: () => {
                    loads.dialog++;
                    if (failNextDialog) {
                        failNextDialog = false;
                        return Promise.reject(new Error('offline'));
                    }
                    return import('@angular/material/dialog').then(module => module.MatDialog);
                },
                confirm: () => {
                    loads.confirm++;
                    return import('../confirm-dialog/confirm-dialog.component').then(
                        module => module.ConfirmDialogComponent,
                    );
                },
            };
            TestBed.configureTestingModule({
                providers: [
                    { provide: AppLogger, useValue: { warn, error: vi.fn() } },
                    { provide: LiveAnnouncer, useValue: { announce } },
                    { provide: DIALOG_LOADERS, useValue: loaders },
                    {
                        provide: WHEN_IDLE,
                        useValue: (task: () => void) => {
                            idleTasks.push(task);
                            return cancel;
                        },
                    },
                ],
            });
            lazy = TestBed.inject(LazyDialog);
        });

        it('loads nothing until the browser is idle, then the dialog code and the confirm dialog, once', async () => {
            lazy.prefetchWhenIdle();
            lazy.prefetchWhenIdle();
            expect(idleTasks).toHaveLength(1);
            expect(loads).toEqual({ dialog: 0, confirm: 0 });
            idleTasks[0]?.();
            await vi.waitFor(() => expect(loads).toEqual({ dialog: 1, confirm: 1 }));
        });

        it('the first dialog after the prefetch loads nothing more: it opens without a wait, offline too', async () => {
            lazy.prefetchWhenIdle();
            idleTasks[0]?.();
            const answer = firstValueFrom(lazy.confirm({ title: 'Clear the history?' }));
            await vi.waitFor(() => expect(document.querySelector('h2')?.textContent).toContain('Clear the history?'));
            await firstValueFrom(lazy.open(OpenedComponent, {}));
            expect(loads).toEqual({ dialog: 1, confirm: 1 });
            document.querySelector<HTMLButtonElement>('mat-dialog-actions button')?.click();
            expect(await answer).toBe(false);
        });

        it('a prefetch that fails is logged, not announced — the user asked for nothing — and the next open loads again', async () => {
            failNextDialog = true;
            lazy.prefetchWhenIdle();
            idleTasks[0]?.();
            await vi.waitFor(() =>
                expect(warn).toHaveBeenCalledWith(expect.stringMatching(/prefetch/i), expect.anything()),
            );
            expect(announce).not.toHaveBeenCalled();
            await firstValueFrom(lazy.open(OpenedComponent, {}));
            expect(loads.dialog).toBe(2);
        });

        it('a prefetch still waiting for the idle period is cancelled when the app goes away', () => {
            lazy.prefetchWhenIdle();
            TestBed.resetTestingModule();
            expect(cancel).toHaveBeenCalledTimes(1);
        });
    });
});
