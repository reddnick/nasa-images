import { DecimalPipe } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { ProgressSpinner } from 'primeng/progressspinner';

import { AsyncStateComponent } from '../../../../shared';
import { Tail } from '../../state/search.reducer';

/**
 * The end of the result list: the counts (FR-010) and whatever the tail
 * is doing — loading more, the end, the browse cap (FR-011) or a failed
 * page with a retry (FR-019). Presentational.
 */
@Component({
    selector: 'app-list-tail',
    imports: [DecimalPipe, ProgressSpinner, AsyncStateComponent],
    templateUrl: './list-tail.component.html',
    styleUrl: './list-tail.component.scss',
})
export class ListTailComponent {
    readonly tail = input.required<Tail>();
    readonly counts = input.required<{ loaded: number; total: number } | null>();
    readonly retry = output<void>();
}
