import { Component, input } from '@angular/core';

/**
 * FR-019: "Offline" in the header while the device is offline and sync shows nothing. The status region
 * is always there, so the change is announced politely when it comes. Presentational.
 */
@Component({
    selector: 'app-offline-indicator',
    template: `<span role="status" class="text-sm font-medium text-on-surface-variant">{{
        shown() ? 'Offline' : ''
    }}</span>`,
})
export class OfflineIndicatorComponent {
    readonly shown = input.required<boolean>();
}
