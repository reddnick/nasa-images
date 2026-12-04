import { Component, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatIconButton } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatError, MatFormField, MatHint, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';

/**
 * A password input (auth/accounts plan «Pages»): masked, with a show/hide
 * toggle (`aria-pressed`), never trimmed, never stored anywhere but its
 * form control (FR-018). The error is decided by the page — shown on
 * submit, not while typing — and passed in as text.
 */
@Component({
    selector: 'app-password-field',
    imports: [ReactiveFormsModule, MatFormField, MatLabel, MatInput, MatHint, MatError, MatSuffix, MatIconButton],
    templateUrl: './password-field.component.html',
})
export class PasswordFieldComponent {
    readonly control = input.required<FormControl<string>>();
    readonly label = input.required<string>();
    readonly inputId = input.required<string>();
    readonly autocomplete = input.required<'current-password' | 'new-password'>();
    readonly hint = input<string | null>(null);
    readonly error = input<string | null>(null);
    readonly readonly = input(false);

    protected readonly isVisible = signal(false);
    /** Material shows `mat-error` exactly when the page has an error to show. */
    protected readonly errorState: ErrorStateMatcher = { isErrorState: () => this.error() !== null };
}
