import { Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
    MAT_DIALOG_DATA,
    MatDialog,
    MatDialogActions,
    MatDialogClose,
    MatDialogContent,
    MatDialogTitle,
} from '@angular/material/dialog';
import { map, Observable } from 'rxjs';

export interface ConfirmDialogData {
    readonly title: string;
    readonly message?: string;
    readonly confirmLabel?: string;
    readonly cancelLabel?: string;
}

/**
 * One question, two answers (query history FR-020, polygon editor FR-027).
 * The dialog starts on Cancel (FR-020, changed 2026-12-03): Enter right away
 * must never run the destructive choice.
 * Opened through `openConfirm`; resolves to `true` only on the confirming
 * button — closing with Escape or the backdrop is a "no".
 */
@Component({
    selector: 'app-confirm-dialog',
    imports: [MatButton, MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose],
    templateUrl: './confirm-dialog.component.html',
    styleUrl: './confirm-dialog.component.scss',
})
export class ConfirmDialogComponent {
    protected readonly data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);
    protected readonly confirmLabel = this.data.confirmLabel ?? 'Confirm';
    protected readonly cancelLabel = this.data.cancelLabel ?? 'Cancel';
}

export function openConfirm(dialog: MatDialog, data: ConfirmDialogData): Observable<boolean> {
    return new Observable<boolean>(subscriber => {
        const ref = dialog.open<ConfirmDialogComponent, ConfirmDialogData, boolean>(ConfirmDialogComponent, {
            data,
            restoreFocus: true,
            maxWidth: '28rem',
        });
        let isAnswered = false;
        // `beforeClosed` answers the moment the user decides; `afterClosed` waits for the exit
        // animation, and a reload in between would lose the decision (QA re-test BUG-1).
        const answer = ref
            .beforeClosed()
            .pipe(map(result => result === true))
            .subscribe({
                next: value => {
                    isAnswered = true;
                    subscriber.next(value);
                },
                complete: () => subscriber.complete(),
            });
        return () => {
            answer.unsubscribe();
            // Nobody waits for the answer any more (sync QA 2026-12-05 BUG 1: answered on another
            // page, or the session changed): the question goes too.
            if (!isAnswered) ref.close();
        };
    });
}
