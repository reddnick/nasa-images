import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DestroyRef, inject, Injectable, Injector, Type } from '@angular/core';
// Types only: the dialog code itself is loaded by `import()` on the first open (perf item 4).
import type { MatDialog, MatDialogConfig, MatDialogRef } from '@angular/material/dialog';
import { catchError, defer, forkJoin, from, isObservable, map, Observable, of, switchMap, take } from 'rxjs';

import { WHEN_IDLE } from '../../../core/lifecycle/when-idle.token';
import { AppLogger } from '../../../core/logging/app-logger';
import type { ConfirmDialogData } from '../confirm-dialog/confirm-dialog.component';

import { DIALOG_LOADERS } from './dialog-loaders';

/**
 * Material dialogs without Material's dialog code on the first page (perf
 * item 4): `@angular/material/dialog`, `@angular/cdk/dialog` and the confirm
 * dialog load on the first open, alongside the component being opened. The
 * dialog is the root `MatDialog`, as `inject(MatDialog)` gave before, so
 * focus trapping and `restoreFocus` behave the same — the element focused
 * when `open` runs is the one focus returns to. Once the search field is
 * drawn, the page asks for the same code at the browser's next idle period
 * (`prefetchWhenIdle`, owner 2026-12-05), so the first dialog has nothing to
 * wait for and still opens offline.
 */
@Injectable({ providedIn: 'root' })
export class LazyDialog {
    private readonly injector = inject(Injector);
    private readonly logger = inject(AppLogger);
    private readonly announcer = inject(LiveAnnouncer);
    private readonly loaders = inject(DIALOG_LOADERS);
    private readonly whenIdle = inject(WHEN_IDLE);
    private readonly destroyRef = inject(DestroyRef);
    private dialog: Promise<MatDialog> | null = null;
    private confirmDialog: Promise<Type<unknown>> | null = null;
    private isPrefetchScheduled = false;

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
     * decision (QA re-test BUG-1). A question nobody waits for any more is closed (sync QA
     * 2026-12-05 BUG 1: answered on another page, or the session changed). A question that cannot
     * load is a no, logged and announced.
     */
    confirm(data: ConfirmDialogData): Observable<boolean> {
        const component$ = defer(() => this.confirmComponent());
        return this.open<unknown, ConfirmDialogData, boolean>(component$, {
            data,
            restoreFocus: true,
            maxWidth: '28rem',
        }).pipe(
            switchMap(ref => answerOf(ref)),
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

    /**
     * Loads the dialog code and the confirm dialog at the browser's next idle period, once per app.
     * A failed prefetch is only logged — the user asked for nothing — and the first dialog loads again.
     */
    prefetchWhenIdle(): void {
        if (this.isPrefetchScheduled) return;
        this.isPrefetchScheduled = true;
        const cancel = this.whenIdle(() => {
            Promise.all([this.matDialog(), this.confirmComponent()]).catch((error: unknown) =>
                this.logger.warn('The dialog code could not prefetch; the first dialog loads it', { error }),
            );
        });
        this.destroyRef.onDestroy(cancel);
    }

    /** Each loaded once; a failed load is forgotten, so the next call tries again. */
    private matDialog(): Promise<MatDialog> {
        this.dialog ??= this.loaders.dialog().then(
            type => this.injector.get(type),
            (error: unknown) => {
                this.dialog = null;
                throw error;
            },
        );
        return this.dialog;
    }

    private confirmComponent(): Promise<Type<unknown>> {
        this.confirmDialog ??= this.loaders.confirm().catch((error: unknown) => {
            this.confirmDialog = null;
            throw error;
        });
        return this.confirmDialog;
    }
}

/** The dialog's result as it starts to close; unsubscribed before that, the dialog closes too. */
function answerOf(ref: MatDialogRef<unknown, boolean>): Observable<boolean | undefined> {
    return new Observable<boolean | undefined>(subscriber => {
        let isAnswered = false;
        const answer = ref.beforeClosed().subscribe({
            next: value => {
                isAnswered = true;
                subscriber.next(value);
            },
            error: (error: unknown) => subscriber.error(error),
            complete: () => subscriber.complete(),
        });
        return () => {
            answer.unsubscribe();
            if (!isAnswered) ref.close();
        };
    });
}
