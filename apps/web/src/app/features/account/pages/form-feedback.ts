import { computed, Signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ValidationErrors } from '@angular/forms';
import { map, of, switchMap, takeWhile, timer } from 'rxjs';

import { FormErrorItem } from '../components/form-error-summary/form-error-summary.component';
import { firstErrorMessage } from '../data/account.validators';
import { Operation } from '../state/account.reducer';

/** What a form's error summary shows (SC-008): the message and the fields it names. */
export interface FormSummary {
    readonly message: string;
    readonly items: readonly FormErrorItem[];
}

/** The server's issue for one field of a failed operation, in the app's words (FR-022). */
export function serverIssue(operation: Operation, field: string): string | null {
    if (operation.status !== 'failed') return null;
    return operation.error.fieldIssues.find(issue => issue.field === field)?.message ?? null;
}

/** A field's message: its client rule first (shown on submit), else what the server refused. */
export function fieldMessage(
    isSubmitted: boolean,
    errors: ValidationErrors | null,
    operation: Operation,
    field: string,
): string | null {
    return (isSubmitted ? firstErrorMessage(errors) : null) ?? serverIssue(operation, field);
}

/**
 * FR-011: seconds until a limit lifts, counting down once a second from the
 * failure that carried `retryAfterSeconds`; 0 when nothing is limited. Call
 * in an injection context (a field initialiser).
 */
export function retryCountdown(operation: Signal<Operation>, now: () => number = () => Date.now()): Signal<number> {
    const until = computed(() => {
        const current = operation();
        return current.status === 'failed' && current.error.retryAfterSeconds !== null
            ? now() + current.error.retryAfterSeconds * 1000
            : 0;
    });
    const tick = toSignal(
        toObservable(until).pipe(
            switchMap(end =>
                end > now()
                    ? timer(0, 1000).pipe(
                          map(() => now()),
                          takeWhile(at => at < end, true),
                      )
                    : of(now()),
            ),
        ),
        { initialValue: now() },
    );
    return computed(() => Math.max(0, Math.ceil((until() - tick()) / 1000)));
}
