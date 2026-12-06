import { Component, inject } from '@angular/core';
import { Store } from '@ngrx/store';

import { platformActions } from '../../state/platform.actions';
import { selectUpdateNotice } from '../../state/platform.selectors';
import { UpdateNoticeComponent } from '../update-notice/update-notice.component';

/**
 * FR-014: the update notice as the shell places it, at the bottom of the window over the page — inside `@defer`, reading the store
 * itself, so none of the platform domain reaches the initial bundle.
 */
@Component({
    selector: 'app-update-bar',
    imports: [UpdateNoticeComponent],
    template: `<app-update-notice [notice]="notice()" (reload)="onReload()" (dismiss)="onDismiss()" />`,
})
export class UpdateBarComponent {
    private readonly store = inject(Store);
    protected readonly notice = this.store.selectSignal(selectUpdateNotice);

    protected onReload(): void {
        this.store.dispatch(platformActions.reloadClicked());
    }

    protected onDismiss(): void {
        this.store.dispatch(platformActions.noticeDismissed());
    }
}
