import { DecimalPipe } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatProgressSpinner } from '@angular/material/progress-spinner';

import { Tail } from '../../state/search.reducer';

/**
 * The end of the result list as a bar of fixed height, so a loading or
 * failed tail never changes the list's size (FR-018 "layout stable"):
 * the counts (FR-010) and whatever the tail is doing — loading more, the
 * end, the browse cap (FR-011), a failed page with a retry (FR-019), or —
 * offline past a saved batch — that more results need a connection (PWA FR-009).
 */
@Component({
    selector: 'app-list-tail',
    imports: [DecimalPipe, MatButton, MatProgressSpinner],
    templateUrl: './list-tail.component.html',
    styleUrl: './list-tail.component.scss',
})
export class ListTailComponent {
    readonly tail = input.required<Tail>();
    readonly counts = input.required<{ loaded: number; total: number } | null>();
    readonly retry = output<void>();
}
