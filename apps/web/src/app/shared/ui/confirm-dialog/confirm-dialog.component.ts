import { Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
    MAT_DIALOG_DATA,
    MatDialogActions,
    MatDialogClose,
    MatDialogContent,
    MatDialogTitle,
} from '@angular/material/dialog';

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
 * Opened through `LazyDialog.confirm`, which loads this file on the first
 * question (perf item 4) and resolves to `true` only on the confirming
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
