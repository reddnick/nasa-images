import { LiveAnnouncer } from '@angular/cdk/a11y';
import { inject, Injectable, Injector, Type } from '@angular/core';
// Types only: the dialog code itself is loaded by `import()` on the first open (perf item 4).
import type { MatDialog, MatDialogConfig, MatDialogRef } from '@angular/material/dialog';
import { catchError, forkJoin, from, isObservable, map, Observable, of, switchMap, take } from 'rxjs';

import { AppLogger } from '../../../core/logging/app-logger';
import type { ConfirmDialogData } from '../confirm-dialog/confirm-dialog.component';

/**
 * Material dialogs without Material's dialog code on the first page (perf
 * item 4): `@angular/material/dialog`, `@angular/cdk/dialog` and the confirm
 * dialog load on the first open, alongside the component being opened. The
 * dialog is the root `MatDialog`, as `inject(MatDialog)` gave before, so
 * focus trapping and `restoreFocus` behave the same — the element focused
 * when `open` runs is the one focus returns to.
 */
@Injectable({ providedIn: 'root' })
export class LazyDialog {
    private readonly injector = inject(Injector);
    private readonly logger = inject(AppLogger);
    private readonly announcer = inject(LiveAnnouncer);
    private dialog: Promise<MatDialog> | null = null;

    /**
     * `MatDialog.open`, once the dialog code and `component` (a type, or one still loading) are both
     * there; fails when either cannot load, and the next call tries again.
     */
    open<T, D = unknown, R = unknown>(
        component: Type<T> | Observable<Type<T>>,
        config: MatDialogConfig<D>,
    ): Observable<MatDialogRef<T, R>> {
        const component$ = isObservable(component) ? component.pipe(take(1)) : of(component);
        return forkJoin([from(this.matDialog()), component$]).pipe(
            map(([dialog, type]) => dialog.open<T, D, R>(type, config)),
        );
    }

    /**
     * One question, two answers (query history FR-020, polygon editor FR-027, sync FR-018, FR-022):
     * `true` only on the confirming button — Escape, the backdrop and Cancel are a no. Answers as the
     * dialog starts to close, not after its exit animation: a reload in between would lose the
     * decision (QA re-test BUG-1). A question that cannot load is a no, logged and announced.
     */
    confirm(data: ConfirmDialogData): Observable<boolean> {
        const component$ = from(import('../confirm-dialog/confirm-dialog.component')).pipe(
            map(module => module.ConfirmDialogComponent),
        );
        return this.open<unknown, ConfirmDialogData, boolean>(component$, {
            data,
            restoreFocus: true,
            maxWidth: '28rem',
        }).pipe(
            switchMap(ref => ref.beforeClosed()),
            map(result => result === true),
            catchError((error: unknown) => {
                this.logger.warn('A question could not open', { title: data.title, error });
                this.announcer
                    .announce('The question could not open. Try again.')
                    .catch((announceError: unknown) => this.logger.warn('Announcement failed', { announceError }));
                return of(false);
            }),
        );
    }

    private matDialog(): Promise<MatDialog> {
        this.dialog ??= import('@angular/material/dialog').then(
            module => this.injector.get(module.MatDialog),
            (error: unknown) => {
                this.dialog = null;
                throw error;
            },
        );
        return this.dialog;
    }
}
