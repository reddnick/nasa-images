import { InjectionToken, Type } from '@angular/core';
// Types only: the code behind them loads through the `import()`s below (perf item 4).
import type { MatDialog } from '@angular/material/dialog';

/** How `LazyDialog` loads Material's dialog service and the confirm dialog; a token so tests can count. */
export interface DialogLoaders {
    readonly dialog: () => Promise<Type<MatDialog>>;
    readonly confirm: () => Promise<Type<unknown>>;
}

export const DIALOG_LOADERS = new InjectionToken<DialogLoaders>('DIALOG_LOADERS', {
    providedIn: 'root',
    factory: (): DialogLoaders => ({
        dialog: () => import('@angular/material/dialog').then(module => module.MatDialog),
        confirm: () =>
            import('../confirm-dialog/confirm-dialog.component').then(module => module.ConfirmDialogComponent),
    }),
});
