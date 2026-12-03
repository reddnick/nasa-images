import { Component, computed, effect, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { merge } from 'rxjs';

import { AccountErrorReason } from '../../data/account-errors';
import { DeletionConfirmation } from '../../data/account.models';
import { currentPasswordValidator, deletionEmailValidator, firstErrorMessage } from '../../data/account.validators';
import { Operation } from '../../state/account.reducer';
import { retryCountdown } from '../form-feedback';
import { PasswordFieldComponent } from '../password-field/password-field.component';

/** Reasons shown on a field rather than as the section's alert. */
const FIELD_REASONS: ReadonlySet<AccountErrorReason> = new Set(['wrong-password', 'email-mismatch', 'invalid']);

/**
 * Deleting the account (FR-016, FR-017; owner question 5: an inline
 * section of the account page). It asks for the password; "Forgot your
 * password?" next to that field switches to typing the account's email,
 * which is shown. The button names what is erased.
 */
@Component({
    selector: 'app-delete-account-form',
    imports: [
        ReactiveFormsModule,
        MatButton,
        MatFormField,
        MatLabel,
        MatInput,
        MatHint,
        MatError,
        PasswordFieldComponent,
    ],
    templateUrl: './delete-account-form.component.html',
})
export class DeleteAccountFormComponent {
    readonly email = input.required<string>();
    readonly operation = input.required<Operation>();
    readonly confirmed = output<DeletionConfirmation>();

    protected readonly isOpen = signal(false);
    protected readonly way = signal<DeletionConfirmation['confirmation']>('password');
    protected readonly password = new FormControl('', { nonNullable: true, validators: [currentPasswordValidator] });
    protected readonly typedEmail = new FormControl('', { nonNullable: true, validators: [deletionEmailValidator] });
    /** One form for `ngSubmit`; only the control of the chosen way is checked. */
    protected readonly form = new FormGroup({ password: this.password, email: this.typedEmail });

    private readonly isSubmitted = signal(false);
    private readonly value = toSignal(merge(this.password.valueChanges, this.typedEmail.valueChanges), {
        initialValue: '',
    });

    protected readonly isPending = computed(() => this.operation().status === 'pending');
    protected readonly secondsLeft = retryCountdown(this.operation);
    protected readonly failure = computed(() => {
        const operation = this.operation();
        return operation.status === 'failed' && !FIELD_REASONS.has(operation.error.reason)
            ? operation.error.message
            : null;
    });
    protected readonly passwordError = computed(() => {
        this.value();
        return (
            (this.isSubmitted() ? firstErrorMessage(this.password.errors) : null) ?? this.fieldFailure('wrong-password')
        );
    });
    protected readonly emailError = computed(() => {
        this.value();
        return (
            (this.isSubmitted() ? firstErrorMessage(this.typedEmail.errors) : null) ??
            this.fieldFailure('email-mismatch')
        );
    });
    protected readonly emailState: ErrorStateMatcher = { isErrorState: () => this.emailError() !== null };

    constructor() {
        // A refused password is cleared (plan «Pages»: password fields).
        effect(() => {
            const operation = this.operation();
            if (operation.status === 'failed' && operation.error.reason === 'wrong-password') {
                this.password.reset('');
                // The emptied field is not a new client error: the server's answer stays the message.
                this.isSubmitted.set(false);
            }
        });
    }

    protected toggle(): void {
        this.isOpen.set(!this.isOpen());
        this.isSubmitted.set(false);
    }

    protected useEmail(isEmail: boolean): void {
        this.way.set(isEmail ? 'email' : 'password');
        this.isSubmitted.set(false);
    }

    protected submit(): void {
        if (this.isPending() || this.secondsLeft() > 0) return;
        this.isSubmitted.set(true);
        if (this.way() === 'password') {
            if (this.password.invalid) return;
            this.confirmed.emit({ confirmation: 'password', password: this.password.value });
        } else {
            if (this.typedEmail.invalid) return;
            this.confirmed.emit({ confirmation: 'email', email: this.typedEmail.value });
        }
    }

    private fieldFailure(reason: AccountErrorReason): string | null {
        const operation = this.operation();
        return operation.status === 'failed' && operation.error.reason === reason ? operation.error.message : null;
    }
}
