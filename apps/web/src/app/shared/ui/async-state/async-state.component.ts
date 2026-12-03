import { Component, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatProgressSpinner } from '@angular/material/progress-spinner';

export type AsyncStateKind = 'hint' | 'loading' | 'empty' | 'error';

/**
 * The non-data states every async view must render (root CLAUDE.md,
 * FR-018): a hint before anything happens, loading, empty, and an error
 * that offers a retry (FR-019). One component so they look and read alike.
 */
@Component({
    selector: 'app-async-state',
    imports: [MatButton, MatProgressSpinner],
    templateUrl: './async-state.component.html',
    styleUrl: './async-state.component.scss',
})
export class AsyncStateComponent {
    readonly kind = input.required<AsyncStateKind>();
    readonly title = input('');
    readonly message = input('');
    readonly retryLabel = input('Try again');
    readonly retry = output<void>();
}
