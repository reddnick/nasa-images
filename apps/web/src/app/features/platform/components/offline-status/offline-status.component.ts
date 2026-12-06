import { Component, inject } from '@angular/core';
import { Store } from '@ngrx/store';

import { selectIsOfflineIndicatorShown } from '../../state/platform.selectors';
import { OfflineIndicatorComponent } from '../offline-indicator/offline-indicator.component';

/**
 * FR-019: the offline indicator as the shell places it — inside `@defer`, so none of the platform domain
 * reaches the initial bundle; it reads the store itself for the same reason (as sync's indicator does).
 */
@Component({
    selector: 'app-offline-status',
    imports: [OfflineIndicatorComponent],
    template: `<app-offline-indicator [shown]="shown()" />`,
})
export class OfflineStatusComponent {
    protected readonly shown = inject(Store).selectSignal(selectIsOfflineIndicatorShown);
}
